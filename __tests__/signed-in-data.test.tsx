/**
 * The whole app with its own session, data layer and database code: when it may load something,
 * how it asks the server, and what is left after a sign-out. The network and the socket are fakes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Paths } from "expo-file-system";
import { router } from "expo-router";
import {
    act,
    fireEvent,
    renderHook,
    renderRouter,
    screen,
    waitFor,
} from "expo-router/testing-library";

import { AppState } from "react-native";

import { startData, useDataState } from "@/features/data/data";
import { session } from "@/features/session/session";
import { update } from "@/features/update/update";
import { VERSIONS_PATH } from "@shared/app-version";
import type { Account } from "@shared/session";

import { account, grant } from "./helpers/fake-session";
import { files } from "./helpers/fake-sqlite";
import { activity, question } from "./helpers/inbox";

const API = "https://api.example.test";
const TEAMS = "/api/v2/team/getMyTeams/";

interface FakeSocket {
    account: Account;
    connect: () => void;
    event: (name: string, payload: unknown) => void;
    close: jest.Mock;
}
const mockSockets: FakeSocket[] = [];
/** What was sent over any of them. */
const mockSent: string[] = [];
/** What was sent with no answer asked for. */
const mockTold: string[] = [];

// The link with a preview draws nothing without the device's own views.
jest.mock("expo-router", () => ({
    ...jest.requireActual("expo-router"),
    Link: jest.requireActual("./helpers/link").Link,
}));
jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    randomUUID: () => jest.requireActual("node:crypto").randomUUID(),
}));
jest.mock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { version: "1.0.0" } },
}));
jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: "https://live.example.test" },
}));
jest.mock("@/platform/socket", () => ({
    connectSocket: (_base: string, who: Account) => {
        const socket: Partial<FakeSocket> = { account: who, close: jest.fn() };
        mockSockets.push(socket as FakeSocket);
        return {
            onConnect: (handler: () => void) => void (socket.connect = handler),
            onClose: () => {},
            onEvent: (handler: FakeSocket["event"]) => void (socket.event = handler),
            request: async (name: string) => {
                mockSent.push(name);
                return { ok: true };
            },
            send: (name: string) => void mockTold.push(name),
            close: socket.close,
        };
    },
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const TIME = "2026-12-01T10:00:00.000Z";
const text = (value: string) => [{ type: "text", text: value, styles: {} }];
const message = {
    id: "m1",
    channelId: "c1",
    seq: 1,
    replyCount: 1,
    isThreadReply: false,
    sender: { userId: "ben", userName: "Ben" },
    body: [{ type: "paragraph", content: text("A private line") }],
    tsSent: TIME,
    tsUpdated: TIME,
    deletedAt: null,
};
const reply = {
    ...message,
    id: "m2",
    seq: 2,
    isThreadReply: true,
    parentId: "m1",
    threadRootId: "m1",
    body: [{ type: "paragraph", content: text("A private reply") }],
};
const chat = {
    id: "c1",
    kind: 2,
    title: "Private chat",
    unreadCount: 1,
    latestMessage: message,
    tsCreated: TIME,
};

const answers: Record<string, unknown> = {
    [TEAMS]: [
        { teamId: "t1", teamName: "One" },
        { teamId: "t2", teamName: "Two" },
    ],
    "/api/v3/channels/": { channels: [chat] },
    "/api/v3/channels/c1/messages/": { server_time: TIME, data: { messages: [message] } },
    "/api/v3/channels/c1/threads/": { server_time: TIME, data: { messages: [reply] } },
    "/api/v2/app/session/end/": { ended: true },
    "/api/v2/task/questions/open/": { questions: [], answered: [] },
    "/api/v2/inbox/": { server_time: TIME, data: { items: [] } },
    "/api/v3/activities/": { server_time: TIME, activities: [] },
    "/api/v2/team/getTeamMembers/": { data: { members: [] }, has_more: false },
};
const mockFetch = jest.fn(async (url: string, _init: RequestInit) => ({
    status: 200,
    text: async () => JSON.stringify(answers[new URL(url).pathname] ?? {}),
    headers: new Headers(),
}));
/**
 * What was asked for, without the calls that end a session and the question which versions the
 * server takes: that one is asked at every start, and says nothing about the person.
 */
const asked = () =>
    mockFetch.mock.calls
        .map(([url]) => url.replace(API, ""))
        .filter((path) => !path.includes("/session/") && path !== VERSIONS_PATH);

async function openAs(over: Partial<Account>) {
    await renderRouter("./src/app", { initialUrl: "/" });
    await act(async () => session.start({ ...grant, account: { ...account, ...over } }));
}
async function openChats() {
    await openAs({});
    await waitFor(() => expect(mockSockets).toHaveLength(1));
    await act(async () => mockSockets[0]!.connect());
    expect(await screen.findByText("Private chat")).toBeOnTheScreen();
}

const systemFetch = globalThis.fetch;
beforeEach(() => {
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    mockFetch.mockClear();
    mockSockets.length = 0;
});
afterEach(async () => {
    await act(async () => session.signOut());
    globalThis.fetch = systemFetch;
});

test("nothing is loaded or opened before the person confirmed the account", async () => {
    await openAs({ toConfirm: true });
    await screen.findByRole("button", { name: "Open Genos" });
    expect(asked()).toEqual([]);
    expect(files.size).toBe(0);
    expect(mockSockets).toHaveLength(0);

    await fireEvent.press(screen.getByRole("button", { name: "Open Genos" }));
    await waitFor(() => expect(mockSockets).toHaveLength(1));
    expect(files.size).toBe(1);
});

test("only the list of teams is loaded before the team is known, then that team's chats", async () => {
    await openAs({ teamId: null });
    await screen.findByText("Two");
    expect(asked()).toEqual([TEAMS]);
    expect(files.size).toBe(0);
    expect(mockSockets).toHaveLength(0);

    await fireEvent.press(screen.getByText("Two"));
    await waitFor(() => expect(mockSockets).toHaveLength(1));
    expect(mockSockets[0]!.account.teamId).toBe("t2");
    await act(async () => mockSockets[0]!.connect());
    expect(await screen.findByText("Private chat")).toBeOnTheScreen();
    expect(asked()).toContain("/api/v3/channels/?team_id=t2");
});

test("every request goes out the session's way: no cookies, no redirects, a time limit", async () => {
    await openChats();
    expect(asked()).toContain("/api/v3/channels/?team_id=t1");
    for (const [, init] of mockFetch.mock.calls) {
        expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
        expect(init.signal).toBeInstanceOf(AbortSignal);
    }
});

test("a sign-out stops the connection and leaves nothing on the device or in memory", async () => {
    await openChats();
    const old = (await startData(account))!;
    const [socket] = mockSockets;
    await act(async () => session.signOut());

    expect(await screen.findByText("Sign in to Genos")).toBeOnTheScreen();
    expect(socket!.close).toHaveBeenCalled();
    expect(files.size).toBe(0);
    const { result } = await renderHook(() => useDataState());
    expect(result.current).toEqual({ status: "starting" });
    // What still comes in reaches nobody.
    mockFetch.mockClear();
    socket!.event("message.created", { ...message, id: "m2", seq: 2 });
    await old.sync!.catchUp("c1");
    expect(asked()).toEqual([]);
});

test("a version that is too old stops sending, keeps what is written, and goes on later", async () => {
    await openChats();
    const old = (await startData(account))!;
    await old.store.setDraft("c1", "Not sent yet");
    const [socket] = mockSockets;
    try {
        answers[VERSIONS_PATH] = { iphone: { minimum: "2.0.0" } };
        await act(async () => void (await update.check()));
        expect(await screen.findByText("Update Genos")).toBeOnTheScreen();
        await waitFor(() => expect(socket!.close).toHaveBeenCalled());
        mockFetch.mockClear();
        await act(async () => old.sync!.flush());
        expect(asked()).toEqual([]);
        expect(files.size).toBe(1);
        expect(mockSockets).toHaveLength(1);
    } finally {
        delete answers[VERSIONS_PATH];
    }
    await act(async () => void (await update.check()));
    await waitFor(() => expect(mockSockets).toHaveLength(2));
    const now = (await startData(account))!;
    expect(now).not.toBe(old);
    expect((await now.store.drafts()).c1).toBe("Not sent yet");
});

test("an open chat goes with the sign-out, with what was typed and written in it", async () => {
    await openChats();
    const data = (await startData(account))!;
    await act(async () => router.push("/chat/c1"));
    expect(await screen.findByText("A private line")).toBeOnTheScreen();
    await act(async () => router.push("/chat/c1/thread/m1"));
    expect(await screen.findByText("A private reply")).toBeOnTheScreen();
    expect(data.rooms.size).toBe(2);
    await fireEvent.changeText(screen.getByLabelText("Message"), "half a thought");
    data.reads!.seen(message);

    mockSent.length = 0;
    await act(async () => session.signOut());
    expect(await screen.findByText("Sign in to Genos")).toBeOnTheScreen();
    expect(screen.queryByText(/A private/, { includeHiddenElements: true })).toBeNull();
    expect(data.rooms.size).toBe(0);
    expect(files.size).toBe(0);

    await act(async () => session.start({ ...grant, account: { ...account, userId: "u2" } }));
    const next = (await startData(account))!;
    expect(next).not.toBe(data);
    expect(next.chats.get().drafts).toEqual({});
    expect(await next.store.messages("c1")).toEqual([]);
    expect(await next.store.unsent()).toEqual([]);
    await act(async () => data.reads!.flush());
    expect(mockSent).toEqual([]);
});

test("a chat is on the device before it is first opened, and goes with the sign-out", async () => {
    await openChats();
    const data = (await startData(account))!;
    // Nobody opened it: it is fetched once the list is there.
    await waitFor(async () => expect(await data.store.messages("c1")).toHaveLength(2));
    await act(async () => session.signOut());
    expect(files.size).toBe(0);
});

test("after a break the chats on the screen are brought up to date first", async () => {
    const list = answers["/api/v3/channels/"];
    const others = ["c2", "c3", "c4"];
    answers["/api/v3/channels/"] = {
        channels: [chat, ...others.map((id) => ({ ...chat, id, title: id, latestMessage: null }))],
    };
    const nothing = { server_time: TIME, data: { messages: [] } };
    for (const id of others) {
        answers[`/api/v3/channels/${id}/messages/`] = nothing;
        answers[`/api/v3/channels/${id}/threads/`] = nothing;
    }
    // The message of the thread that is opened below.
    const root = { ...message, id: "m9", channelId: "c3", seq: 1, replyCount: 0 };
    answers["/api/v3/channels/c3/messages/"] = { server_time: TIME, data: { messages: [root] } };
    await openChats();
    const data = (await startData(account))!;
    await act(async () => {
        for (const id of ["c1", ...others]) await data.sync!.catchUp(id);
    });
    // c4 is opened, then a thread of c3 over it.
    await act(async () => router.push("/chat/c4"));
    await act(async () => router.push("/chat/c3/thread/m9"));
    await waitFor(() => expect(data.rooms.size).toBe(2));
    const fetched = () =>
        asked().flatMap((path) => /^\/api\/v3\/channels\/(c\d)\/messages\//.exec(path)?.[1] ?? []);
    await waitFor(() => expect(fetched()).toContain("c3"));
    mockFetch.mockClear();

    await act(async () => mockSockets[0]!.connect());
    await waitFor(() => expect(fetched()).toHaveLength(4));
    // The thread on top, the chat under it, then the list from the top.
    expect(fetched()).toEqual([
        "c3",
        "c4",
        ...data.chats
            .get()
            .chats.map((one) => one.id)
            .filter((id) => id !== "c3" && id !== "c4"),
    ]);

    answers["/api/v3/channels/"] = list;
    for (const id of others) {
        delete answers[`/api/v3/channels/${id}/messages/`];
        delete answers[`/api/v3/channels/${id}/threads/`];
    }
});

test("what was written in quick capture is sent once, and goes with the sign-out", async () => {
    await openChats();
    const data = (await startData(account))!;
    const mine = (path: string) =>
        mockFetch.mock.calls.filter(([url, init]) => url === API + path && init.method === "POST");
    answers["/api/v2/todo/items/"] = { itemId: 7 };
    await act(async () => router.push("/capture"));
    const field = await screen.findByLabelText("Quick capture");
    await fireEvent.changeText(field, "Call the print shop");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mine("/api/v2/todo/items/")).toHaveLength(1));
    const body = JSON.parse(String(mine("/api/v2/todo/items/")[0]![1].body));
    expect(body).toMatchObject({ team_id: "t1", title: "Call the print shop" });
    await waitFor(() => expect(data.capture.get().items).toEqual([]));

    // One that waits, and one that is half written.
    mockFetch.mockRejectedValueOnce(new Error("no network"));
    await data.capture.change({ text: "A private to-do" });
    await data.capture.save(() => false);
    await data.capture.change({ text: "A private thought" });
    expect(await data.store.captureDraft()).toMatchObject({ text: "A private thought" });

    await act(async () => session.signOut());
    expect(files.size).toBe(0);
    await act(async () => session.start({ ...grant, account: { ...account, userId: "u2" } }));
    const next = (await startData(account))!;
    expect(next.capture.get()).toMatchObject({ draft: { text: "" }, items: [], notice: null });
    expect(next.capture.get().projects).toEqual([]);
    mockFetch.mockClear();
    await data.capture.flush();
    expect(mine("/api/v2/todo/items/")).toEqual([]);
});

test("the inbox is counted on its tab, and goes with the sign-out", async () => {
    answers["/api/v2/task/questions/open/"] = { questions: [question(1)], answered: [] };
    answers["/api/v3/activities/"] = { server_time: TIME, activities: [activity("a")] };
    await openChats();
    const data = (await startData(account))!;
    await waitFor(() => expect(data.inbox.get()).toMatchObject({ open: 1, unread: 1 }));
    await act(async () => router.navigate("/inbox"));
    expect(await screen.findByText("Which paper width?")).toBeOnTheScreen();
    expect(screen.getByText(/Words of a/)).toBeOnTheScreen();

    // An answer that waits, and one that is half written.
    mockFetch.mockRejectedValueOnce(new Error("no network"));
    await act(() => data.inbox.answer("question:1", { choice: "80 mm" }));
    await data.inbox.saveDraft("question:2", "A private answer");
    expect(await data.store.waiting()).toHaveLength(1);

    await act(async () => session.signOut());
    expect(files.size).toBe(0);
    expect(screen.queryByText("Which paper width?", { includeHiddenElements: true })).toBeNull();
    answers["/api/v2/task/questions/open/"] = { questions: [], answered: [] };
    answers["/api/v3/activities/"] = { server_time: TIME, activities: [] };
    await act(async () => session.start({ ...grant, account: { ...account, userId: "u2" } }));
    const next = (await startData(account))!;
    expect(next.inbox.get()).toMatchObject({ requests: [], activities: [], drafts: {}, open: 0 });
    expect(await next.store.waiting()).toEqual([]);
    // The answer of the person before goes to nobody.
    mockFetch.mockClear();
    await data.inbox.refresh();
    await act(async () => mockSockets.at(-1)!.connect());
    expect(asked().filter((path) => path.includes("/answer/"))).toEqual([]);
});

test("a question goes out with the session's token, and its conversation with the sign-out", async () => {
    await openChats();
    const lines = [{ type: "answer_delta", text: "A private answer" }, { type: "done" }];
    const answer = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (url, init) => {
        if (!url.endsWith("/api/v2/agent/ask/")) return answer(url, init);
        const body = new Response(lines.map((line) => `${JSON.stringify(line)}\n`).join("")).body;
        const headers = new Headers({ "X-Genos-Session": "s1" });
        return { ...(await answer(url, init)), body, headers };
    });
    try {
        await act(async () => router.push("/ask"));
        const field = await screen.findByLabelText("Question");
        await fireEvent.changeText(field, "A private question");
        await fireEvent.press(screen.getByRole("button", { name: "Send question" }));
        expect(await screen.findByText("A private answer")).toBeOnTheScreen();
    } finally {
        mockFetch.mockImplementation(answer);
    }
    const [, init] = mockFetch.mock.calls.find(([url]) => url.endsWith("/agent/ask/"))!;
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${grant.accessToken}` });

    const { ask } = (await startData(account))!;
    expect(ask.get().sessionId).toBe("s1");
    await fireEvent.changeText(screen.getByLabelText("Question"), "A private thought");
    await act(async () => session.signOut());
    expect(files.size).toBe(0);
});

test("quick capture over a chat leaves its text and its chosen files where they are", async () => {
    await openChats();
    const data = (await startData(account))!;
    await act(async () => router.push("/chat/c1"));
    await fireEvent.changeText(await screen.findByLabelText("Message"), "half a thought");
    const picked = join(String(Paths.cache), "hours.pdf");
    mkdirSync(String(Paths.cache), { recursive: true });
    writeFileSync(picked, "%PDF-1.7");
    const uri = pathToFileURL(picked).href;
    // It is still being made ready when the sheet opens.
    const ready = data.outgoing.expect("c1", 1);
    await act(async () => router.push("/capture"));
    await act(async () => {
        await data.outgoing.add("c1", [{ uri, name: "hours.pdf", mime: "application/pdf" }]);
        ready();
    });
    answers["/api/v2/todo/items/"] = { itemId: 8 };
    await fireEvent.changeText(await screen.findByLabelText("Quick capture"), "Print it");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(data.capture.get().items).toEqual([]));
    await act(async () => {
        if (router.canGoBack() && screen.queryByLabelText("Quick capture")) router.back();
    });

    expect(screen).toHavePathname("/chat/c1");
    expect(screen.getByLabelText("Message")).toHaveDisplayValue("half a thought");
    expect(screen.getByRole("button", { name: "Remove hours.pdf" })).toBeOnTheScreen();
    const [file] = data.outgoing.chosen("c1");
    expect(data.outgoing.uri(file!.id)).not.toBeNull();
    // And the message they are for goes nowhere by itself.
    expect(await data.store.unsent()).toEqual([]);
    await act(async () => session.signOut());
    expect(data.outgoing.uri(file!.id)).toBeNull();
});

test("a message with a file is opened out of the inbox, and its file out of the chat", async () => {
    const withFile = {
        ...message,
        id: "m-a",
        seq: 3,
        body: [
            ...message.body,
            { type: "file", props: { url: "/media/hours.pdf", name: "hours.pdf" } },
        ],
        bodyText: "A private line",
    };
    const inside = { server_time: TIME, data: { messages: [withFile] } };
    const before = answers["/api/v3/channels/c1/messages/"];
    answers["/api/v3/channels/c1/messages/"] = inside;
    answers["/api/v3/activities/"] = {
        server_time: TIME,
        activities: [activity("a", { message: withFile })],
    };
    await openChats();
    const data = (await startData(account))!;
    const load = jest.spyOn(data.files, "load").mockResolvedValue(null);
    await act(async () => router.navigate("/inbox"));
    await fireEvent.press(await screen.findByLabelText(/Ben Okafor.*A private line/));
    expect(screen).toHavePathname("/chat/c1");
    await fireEvent.press(await screen.findByText("hours.pdf"));
    expect(load).toHaveBeenCalledWith("/media/hours.pdf", "hours.pdf");
    answers["/api/v3/channels/c1/messages/"] = before;
    answers["/api/v3/activities/"] = { server_time: TIME, activities: [] };
});

test("a sign-out ends every part, also when none of them can be ended as it should", async () => {
    await openChats();
    const data = (await startData(account))!;
    const stuck = () => {
        throw new Error("stuck");
    };
    const { sync, chats, reads, capture, inbox, files: opened, outgoing } = data;
    const stops = [sync!, chats, reads!, capture, inbox, opened, outgoing].map((part) =>
        jest.spyOn(part as { stop: () => unknown }, "stop").mockImplementation(stuck)
    );
    await act(async () => session.signOut());
    stops.forEach((stop) => expect(stop).toHaveBeenCalledTimes(1));
    expect(mockSockets[0]!.close).toHaveBeenCalled();
    expect(files.size).toBe(0);
    expect(await screen.findByText("Sign in to Genos")).toBeOnTheScreen();
    // None of them did end, so it is their own business not to go on: here they are ended.
    stops.forEach((stop) => stop.mockRestore());
    sync!.stop();
    chats.stop();
    reads!.stop();
    capture.stop();
    inbox.stop();
});

test("what the parts ask for at once, at the first connection and at the next one", async () => {
    let now = 0;
    let most = 0;
    const answer = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (url, init) => {
        // Not of the parts: the app asks it before it knows who is signed in.
        if (url.endsWith(VERSIONS_PATH)) return answer(url, init);
        most = Math.max(most, (now += 1));
        await new Promise((done) => setTimeout(done, 5));
        now -= 1;
        return answer(url, init);
    });
    const lists = [
        "/api/v2/inbox/",
        "/api/v2/runtime-config/",
        "/api/v2/task/questions/open/",
        "/api/v2/user/notification-preferences/",
        "/api/v3/activities/",
        "/api/v3/channels/",
        "/api/v3/channels/changed/",
        "/api/v3/flags/",
        "/api/v3/huddles/live/",
        "/api/v3/personal-tags/",
        "/api/v3/pins/",
        "/api/v3/reminders/",
    ];
    const paths = () => asked().map((path) => path.split("?")[0]);
    // As the server answers when nothing is new: without this, every chat here is asked for.
    const changed = "/api/v3/channels/changed/";
    answers[changed] = { all: false, channel_ids: [], known_ids: ["c1"], server_time: TIME };
    const tasks = ["/api/v2/task/getMyAssignedTasks/", "/api/v2/project/projects/"];
    tasks.forEach((path) => (answers[path] = []));
    answers["/api/v2/todo/groups/"] = { groups: [] };
    answers["/api/v2/todo/reminders/"] = { reminders: [] };
    answers["/api/v2/todo/categories/"] = [];
    answers["/api/v2/todo/schedules/"] = [];
    const notes = [
        "personal/meta",
        "team/meta",
        "task/meta",
        "personal/shared/meta",
        "chat/meta",
        "personal/folder",
        "team/folder",
        "recent/meta",
    ].map((list) => `/api/v2/note/${list}/`);
    notes.forEach((path) => (answers[path] = []));
    try {
        await openChats();
        const data = (await startData(account))!;
        await waitFor(() => expect(data.inbox.get().status).toBe("ready"));
        // Also the team's emoji and the account's quick reactions.
        const emoji = ["/api/v2/team-emoji/", "/api/v2/user/preferences/ui-settings/"];
        // And whose picture is where: after that not for half an hour. And then, one at a time, the
        // chat that is not on the device yet, the tasks and the lists of notes.
        const ahead = [
            "/api/v3/channels/c1/messages/",
            "/api/v3/channels/c1/threads/",
            ...tasks,
            ...notes,
            // Once a start: whether there is another team to change to.
            TEAMS,
            // Today's events, for the first look at the to-dos.
            "/api/v2/calendar/list/",
            "/api/v2/user/preferences/ui-settings/",
        ];
        // The to-dos, which are not asked for again so soon while nobody looks at them.
        const todos = ["categories", "groups", "reminders", "schedules"].map(
            (one) => `/api/v2/todo/${one}/`
        );
        const members = "/api/v2/team/getTeamMembers/";
        const first = [...lists, ...emoji, members, ...ahead, ...todos].sort();
        await waitFor(() => expect(paths().sort()).toEqual(first));
        mockFetch.mockClear();
        const asOf = data.inbox.get().asOf!;
        await act(async () => mockSockets[0]!.connect());
        await waitFor(() => expect(data.inbox.get().asOf).toBeGreaterThan(asOf));
        // Nothing for each chat, and no more than a phone sends to one server at once.
        // Those two change seldom: they are not asked for again so soon.
        await waitFor(() => expect(paths().sort()).toEqual(lists));
        expect(most).toBeLessThanOrEqual(6);
    } finally {
        [changed, ...tasks, ...notes].forEach((path) => delete answers[path]);
        mockFetch.mockImplementation(answer);
    }
});

test("what was read just before the app is left is kept", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    await openChats();
    const data = (await startData(account))!;
    data.reads!.seen(message);
    await act(async () => listen.mock.calls.forEach(([, listener]) => listener("background")));
    expect(await data.store.mark("reads.last")).toBe('{"c1":"m1"}');
});

test("the app reports its person while it is in front, not in the background", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    // Only the listeners of this sign-in are to hear the app's state change.
    listen.mockClear();
    await openChats();
    const to = async (state: "active" | "background") =>
        act(async () => listen.mock.calls.forEach(([, listener]) => listener(state)));
    expect(mockTold).toContain("presence.ping");

    mockTold.length = 0;
    await to("background");
    jest.useFakeTimers();
    try {
        await act(() => jest.advanceTimersByTimeAsync(300_000));
        expect(mockTold).toEqual([]);
    } finally {
        jest.useRealTimers();
    }

    await to("active");
    await waitFor(() => expect(mockSockets).toHaveLength(2));
    await act(async () => mockSockets[1]!.connect());
    expect(mockTold).toEqual(["presence.ping"]);
});

test("the next person sees nothing of the one before", async () => {
    await openChats();
    const old = (await startData(account))!;
    await act(async () => session.signOut());

    answers["/api/v3/channels/"] = { channels: [{ ...chat, id: "c9", title: "Another's chat" }] };
    await act(async () => session.start({ ...grant, account: { ...account, userId: "u2" } }));
    await waitFor(() => expect(mockSockets).toHaveLength(2));
    expect((await startData(account))!.chats.get().chats).toEqual([]);
    expect(screen.queryByText("Private chat")).toBeNull();
    // A list that is still asked for does not go out in the name of the new person.
    mockFetch.mockClear();
    await old.chats.refresh();
    expect(asked()).toEqual([]);
    await act(async () => mockSockets[1]!.connect());
    expect(await screen.findByText("Another's chat")).toBeOnTheScreen();
    expect(screen.queryByText("Private chat")).toBeNull();
});
