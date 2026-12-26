/**
 * Changing to another team in the whole app, with its own session, data layer and database code:
 * nothing of one team can be seen in the other, and nothing that is not sent yet is lost. The
 * network and the socket are fakes.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Directory, Paths } from "expo-file-system";
import { router } from "expo-router";
import {
    act,
    fireEvent,
    renderHook,
    renderRouter,
    screen,
    waitFor,
} from "expo-router/testing-library";
import { Alert } from "react-native";

import { redirectSystemPath } from "@/app/+native-intent";
import { offerUndo, useUndo } from "@/components/undo";
import { targetOf } from "@/features/chat/message-body";
import { startData } from "@/features/data/data";
import { PACE } from "@/features/data/other-teams";
import { openAddress } from "@/features/links/open-address";
import { showToast, useToast } from "@/features/safety/toast";
import { session } from "@/features/session/session";
import { invitationShown } from "@/features/teams/invitation";
import { SESSION_KEYS, type Account, type OpenAccount } from "@shared/session";

import { account, grant } from "./helpers/fake-session";
import { files, trouble } from "./helpers/fake-sqlite";

const TEAMS = "/api/v2/team/getMyTeams/";
const ROLE = "/api/v2/note/role/check/";
const TODOS = "/api/v2/todo/items/";

interface FakeSocket {
    account: Account;
    connect: () => void;
    event: (name: string, payload: unknown) => void;
    close: jest.Mock;
}
const mockSockets: FakeSocket[] = [];
/** The messages that went out, each with the team whose connection it took. */
const mockReads: { team: string | null; upTo: string }[] = [];
const mockMessages: { team: string | null; channel: string }[] = [];
let mockSends = true;
/** The content filter of the server does not take a message. */
let mockRefuses = false;
const mockSentAt = {
    replyCount: 0,
    isThreadReply: false,
    tsSent: "2026-12-01T11:00:00.000Z",
    tsUpdated: "2026-12-01T11:00:00.000Z",
    deletedAt: null,
};

/** How often the copies of faces for notifications were thrown away. */
const mockFacesRemoved = jest.fn();
jest.mock("@/platform/push-faces", () => ({
    ...jest.requireActual("@/platform/push-faces"),
    removeFaces: async () =>
        void mockFacesRemoved([...jest.requireActual("./helpers/fake-sqlite").files.keys()]),
}));
jest.mock("expo-router", () => ({
    ...jest.requireActual("expo-router"),
    Link: jest.requireActual("./helpers/link").Link,
}));
jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    randomUUID: () => jest.requireActual("node:crypto").randomUUID(),
    CryptoDigestAlgorithm: {},
    CryptoEncoding: {},
    digestStringAsync: async (_: string, text: string) =>
        jest.requireActual("node:crypto").createHash("sha256").update(text).digest("hex"),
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
            request: async (name: string, payload: Record<string, any>) => {
                if (!mockSends) throw new Error("no connection");
                if (name === "read.advance") {
                    mockReads.push({ team: who.teamId, upTo: payload.last_read_message_id });
                }
                if (name === "message.send" && mockRefuses) {
                    const refusal = { code: "filter_word", error: "no", found: "Crimson" };
                    return { ok: false, code: "BACKEND_ERROR", refusal };
                }
                if (name === "message.send") {
                    const channel = payload.channel_id;
                    mockMessages.push({ team: who.teamId, channel });
                    const sender = { userId: who.userId, userName: who.name };
                    const { body, body_text: bodyText } = payload;
                    const sent = {
                        id: "sent",
                        seq: 2,
                        channelId: channel,
                        sender,
                        body,
                        bodyText,
                    };
                    return { ok: true, data: { ...mockSentAt, ...sent } };
                }
                return { ok: true };
            },
            send: () => {},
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
jest.mock("@/platform/push", () => ({
    pushBuilt: true,
    tapWaits: () => false,
    phone: {
        permission: async () => "undetermined",
        forget: async () => {},
        setBadge: async () => {},
    },
}));
let mockTapped: unknown = null;
const mockTold = new Set<() => void>();
jest.mock("expo-notifications", () => ({
    setNotificationHandler: () => {},
    useLastNotificationResponse: () =>
        jest.requireActual("react").useSyncExternalStore(
            (tell: () => void) => {
                mockTold.add(tell);
                return () => mockTold.delete(tell);
            },
            () => mockTapped
        ),
    clearLastNotificationResponse: () => {
        mockTapped = null;
        mockTold.forEach((tell) => tell());
    },
}));

const TIME = "2026-12-01T10:00:00.000Z";
const line = (team: string, chat: string) => ({
    id: `m-${chat}`,
    channelId: chat,
    seq: 1,
    replyCount: 0,
    isThreadReply: false,
    sender: { userId: `ben-${team}`, userName: `${team} Ben` },
    body: [{ type: "paragraph", content: [{ type: "text", text: `${team} line`, styles: {} }] }],
    bodyText: `${team} line`,
    tsSent: TIME,
    tsUpdated: TIME,
    deletedAt: null,
});
const chatOf = (team: string, id: string, kind = 2) => ({
    id,
    kind,
    title: `${team} chat`,
    unreadCount: 1,
    latestMessage: line(team, id),
    tsCreated: TIME,
});
/** What each team is called in everything it has, so that one word finds all of it. */
const WORDS: Record<string, string> = {
    t1: "Crimson",
    t2: "Turquoise",
    t3: "Ochre",
    t4: "Indigo",
};
const NAMES: Record<string, string> = { t1: "One", t2: "Two", t3: "Three", t4: "Four" };
let mine = ["t1", "t2", "t3"];
/** Chats that were started since: every list of chats has them. */
let newChats: string[] = [];
let online = true;
/** Only the to-dos cannot be reached. */
let todosDown = false;
/** What a chat that is in no list says, as an app from before asks for it. */
let channel: unknown = null;
/** The team of a task or a note, as the server says it. Undefined: it does not say. */
let teamOfThing: string | undefined;
/** Whom the person blocked: for the whole account. */
let blocks: string[] = [];
/** What was changed of a to-do. */
const patched: unknown[] = [];
const posted: { path: string; body: Record<string, unknown> }[] = [];

function answer(url: URL): unknown {
    const path = url.pathname;
    if (path === "/api/v3/tasks/cards/" && url.searchParams.get("ids") === "57") {
        return { cards: [{ taskId: 57, title: "Errand", teamId: teamOfThing }] };
    }
    if (path === ROLE) return teamOfThing ? { role_id: 1, team_id: teamOfThing } : null;
    if (path === "/api/v2/team/invite/preview/") {
        return { valid: true, invited_email: account.email, team_name: "Four", status: "exists" };
    }
    if (path === TEAMS) return mine.map((id) => ({ teamId: id, teamName: NAMES[id] }));
    const team = url.searchParams.get("team_id");
    const word = team ? WORDS[team]! : "";
    if (path === "/api/v3/channels/") {
        const started = newChats.map((id) => chatOf(WORDS[id.slice(2)]!, id));
        return { channels: [chatOf(word, `c-${team}`), ...started] };
    }
    const inside = /^\/api\/v3\/channels\/(c-(t\d))\/(messages|threads)\/$/.exec(path);
    if (inside) {
        const messages = inside[3] === "messages" ? [line(WORDS[inside[2]!]!, inside[1]!)] : [];
        return { server_time: TIME, data: { messages } };
    }
    if (/^\/api\/v3\/channels\/[^/]+\/$/.test(path)) return channel;
    if (path === "/api/v2/app/session/end/") return { ended: true };
    if (path === "/api/v2/task/questions/open/") return { questions: [], answered: [] };
    if (path === "/api/v2/inbox/") return { server_time: TIME, data: { items: [] } };
    if (path === "/api/v3/activities/") return { server_time: TIME, activities: [] };
    if (path === "/api/v2/team/getTeamMembers/") {
        const one = { userId: `ben-${team}`, userName: `${word} Ben`, userEmail: "", role: 1 };
        return { data: { members: [one] }, has_more: false };
    }
    if (path === TODOS) return { itemId: 7 };
    if (path === "/api/v2/team/create/") {
        mine.push("t4");
        return { teamDetails: { teamId: "t4", teamName: NAMES.t4 } };
    }
    if (path === "/api/v2/runtime-config/") return { report_and_block: true };
    if (path === "/api/v3/blocks/") {
        return { blocks: blocks.map((id) => ({ person: { id, name: id }, blockedAt: TIME })) };
    }
    if (path === "/api/v2/todo/groups/") {
        const item = { itemId: 40 + Number(team!.slice(1)), title: `${word} errand` };
        return { groups: [{ localDate: "2026-12-01", items: [item] }] };
    }
    if (path === "/api/v2/todo/categories/" || path === "/api/v2/todo/schedules/") return [];
    if (path === "/api/v2/todo/reminders/") return { reminders: [] };
    const note = { noteId: Number(team?.slice(1)), noteType: 1, title: `${word} plan` };
    if (path === "/api/v2/note/personal/meta/") return [{ ...note, tsUpdated: TIME }];
    if (path === "/api/v2/note/recent/meta/") {
        return { personalNotes: [{ ...note, tsOpenedAt: TIME }] };
    }
    if (/^\/api\/v2\/note\/.*(meta|folder)\/$/.test(path)) return [];
    if (path === "/api/v2/note/personal/single/") {
        const body = [{ type: "paragraph", content: [{ type: "text", text: `${word} secret` }] }];
        return { title: `${word} plan`, body, tsUpdated: TIME };
    }
    return {};
}
const mockFetch = jest.fn(async (address: string, init: RequestInit) => {
    if (!online) throw new Error("no network");
    const url = new URL(address);
    if (todosDown && url.pathname.includes("/todo/")) throw new Error("no network");
    if (init.method === "POST") {
        posted.push({ path: url.pathname, body: JSON.parse(String(init.body ?? "{}")) });
    }
    if (init.method === "PATCH") patched.push(JSON.parse(String(init.body)));
    const said = init.method === "PATCH" ? { itemId: 41, title: "Crimson" } : answer(url);
    return {
        status: said === null ? 404 : 200,
        text: async () => JSON.stringify(said ?? { detail: "no" }),
        headers: new Headers(),
    };
});

const store = () => jest.requireMock("@/platform/key-store").keyStore;
const kept = () => JSON.parse(store().values.get(SESSION_KEYS.account)!) as OpenAccount;
/** Everything in one database file, as text. */
const everythingIn = (name: string) => {
    const { db } = files.get(name)!;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    return JSON.stringify(
        tables.map(({ name: table }) => {
            try {
                return db.prepare(`SELECT * FROM "${String(table)}"`).all();
            } catch {
                return null;
            }
        })
    );
};
const HOME = "genos.db";
const fileOf = (team: string) => `genos-team-${team}.db`;
const seen = (words: RegExp) => screen.queryAllByText(words, { includeHiddenElements: true });

/** `waitFor` takes no check that waits itself: what is done after it would not be drawn. */
async function until(check: () => Promise<void>) {
    for (let left = 50; left; left--) {
        const done = await check().then(
            () => true,
            () => false
        );
        if (done) return;
        await act(async () => void (await jest.advanceTimersByTimeAsync(20)));
    }
    await check();
}

async function connect(team: string) {
    await waitFor(() => expect(mockSockets.some((one) => one.account.teamId === team)).toBe(true));
    const socket = mockSockets.filter((one) => one.account.teamId === team).at(-1)!;
    await act(async () => socket.connect());
    return socket;
}
async function openApp(over: Partial<Account> = {}) {
    await renderRouter("./src/app", { initialUrl: "/" });
    await act(async () => session.start({ ...grant, account: { ...account, ...over } }));
    await connect("t1");
    expect(await screen.findByText("Crimson chat")).toBeOnTheScreen();
    const data = (await startData(account))!;
    await waitFor(() => expect(data.teams.get()).toHaveLength(mine.length));
    return data;
}
const openNow = async () => (await startData(kept()))!;
/** As a person does it: Account, the team, the list. */
async function change(to: string) {
    await act(async () => router.push("/account"));
    await fireEvent.press(await screen.findByRole("button", { name: /^Team/ }));
    await fireEvent.press(await screen.findByRole("button", { name: new RegExp(`^${to}`) }));
}
const chatOn = async (word: string) =>
    expect(await screen.findByText(`${word} chat`)).toBeOnTheScreen();
async function tap(url: string, team?: string) {
    mockTapped = { notification: { request: { content: { data: { url, team } } } } };
    await act(async () => mockTold.forEach((tell) => tell()));
}

const systemFetch = globalThis.fetch;
const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
const pace = { ...PACE };
beforeEach(() => {
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    mockSockets.length = 0;
    mockMessages.length = 0;
    mockReads.length = 0;
    posted.length = 0;
    patched.length = 0;
    mine = ["t1", "t2", "t3"];
    newChats = [];
    online = true;
    mockSends = true;
    mockRefuses = false;
    todosDown = false;
    blocks = [];
    channel = null;
    teamOfThing = undefined;
    invitationShown();
    channel = null;
    mockTapped = null;
    alert.mockClear();
    Object.assign(PACE, { lookAfterMs: 20, sentYetMs: 20 });
});
afterEach(async () => {
    await act(async () => session.signOut());
    globalThis.fetch = systemFetch;
    Object.assign(PACE, pace);
});

test("nothing of one team is on the screen or in the store of the other, both ways", async () => {
    const first = await openApp();
    await until(async () => expect(await first.store.messages("c-t1")).toHaveLength(1));
    await act(async () => router.push("/chat/c-t1"));
    expect(await screen.findByText("Crimson line")).toBeOnTheScreen();
    const [old] = mockSockets;

    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    expect(screen).toHavePathname("/");
    expect(seen(/Crimson/)).toEqual([]);
    expect(old!.close).toHaveBeenCalled();
    const second = await openNow();
    await until(async () => expect(await second.store.messages("c-t2")).toHaveLength(1));
    expect(await second.store.messages("c-t1")).toEqual([]);
    // What still comes in for the team that was left reaches nobody.
    await act(async () => old!.event("message.created", { ...line("Crimson", "c-t1"), id: "x" }));
    expect(seen(/Crimson/)).toEqual([]);

    expect(everythingIn(HOME)).toContain("Crimson");
    expect(everythingIn(HOME)).not.toContain("Turquoise");
    expect(everythingIn(fileOf("t2"))).toContain("Turquoise");
    expect(everythingIn(fileOf("t2"))).not.toContain("Crimson");

    // Back with no network: from the copy on the phone, at once.
    online = false;
    await change("One");
    await chatOn("Crimson");
    expect(seen(/Turquoise/)).toEqual([]);
    expect(everythingIn(HOME)).not.toContain("Turquoise");
    expect(alert).not.toHaveBeenCalled();
});

test("the app starts again in the team that was open, and finds both copies", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    expect(kept()).toMatchObject({ teamId: "t2", homeTeamId: "t1" });
    // As after the app was closed: the account is read back from the key store.
    await act(async () => session.restore());
    expect(session.state).toMatchObject({ account: { teamId: "t2", homeTeamId: "t1" } });
    await change("One");
    await chatOn("Crimson");
    expect(kept()).toMatchObject({ teamId: "t1", homeTeamId: "t1" });
    expect([...files.keys()].sort()).toEqual([fileOf("t2"), HOME].sort());
});

test("what was half typed stays with its team", async () => {
    await openApp();
    await act(async () => router.push("/chat/c-t1"));
    // The last letters are not kept yet when the team is changed.
    await fireEvent.changeText(await screen.findByLabelText("Message"), "half a thought");
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    expect((await openNow()).chats.get().drafts).toEqual({});
    await change("One");
    await chatOn("Crimson");
    await act(async () => router.push("/chat/c-t1"));
    expect(await screen.findByLabelText("Message")).toHaveDisplayValue("half a thought");
});

test("a message that waits is counted, then goes out over the team it was written in", async () => {
    const first = await openApp();
    await until(async () => expect(await first.store.messages("c-t1")).toHaveLength(1));
    first.reads!.seen(line("Crimson", "c-t1") as never);
    mockSends = false;
    await first.store.addUnsent({
        correlationId: "u1",
        channelId: "c-t1",
        parentId: null,
        body: [{ type: "paragraph", content: [] }],
        bodyText: "Crimson words",
        createdAt: 1,
        failed: false,
    });
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    // Its connection is made unseen, and it is still the other team that is open.
    const unseen = await connect("t1");
    expect(mockMessages).toEqual([]);
    await act(async () => router.push("/account"));
    await fireEvent.press(await screen.findByRole("button", { name: /^Team/ }));
    expect(await screen.findByText("1 not sent")).toBeOnTheScreen();
    await act(async () => router.dismissAll());

    mockSends = true;
    await act(async () => unseen.connect());
    await waitFor(() => expect(mockMessages).toEqual([{ team: "t1", channel: "c-t1" }]));
    // One's own message is read too, or the server would count it as unread.
    await waitFor(() => expect(mockReads).toContainEqual({ team: "t1", upTo: "sent" }));
    // Once all is sent that connection ends, and nothing of it was shown.
    await waitFor(() => expect(unseen.close).toHaveBeenCalled());
    expect(seen(/Crimson/)).toEqual([]);
    expect(everythingIn(fileOf("t2"))).not.toContain("Crimson");
    const back = everythingIn(HOME);
    expect(back).not.toContain('"correlation_id":"u1"');
});

/** The list of teams says that this much of another one is not sent. */
async function saysNotSent(count: number) {
    await act(async () => router.push("/account"));
    await fireEvent.press(await screen.findByRole("button", { name: /^Team/ }));
    expect(await screen.findByText(`${count} not sent`)).toBeOnTheScreen();
    await act(async () => router.dismissAll());
}

test("to-dos are one team's, and one that waits goes out to the team it was written in", async () => {
    const first = await openApp();
    await first.todos.refresh();
    expect(first.todos.get().todos.map(({ title }) => title)).toEqual(["Crimson errand"]);
    todosDown = true;
    await first.todos.add({ title: "Crimson tickets", day: "2026-12-01" });
    await first.todos.tick("41", true);
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    todosDown = false;
    const second = await openNow();
    await second.todos.refresh();
    expect(second.todos.get().todos.map(({ title }) => title)).toEqual(["Turquoise errand"]);
    // The tick waits too, but only what was written is told.
    await saysNotSent(1);

    const unseen = await connect("t1");
    const made = () => posted.filter(({ path }) => path === TODOS);
    await waitFor(() => expect(made()).toHaveLength(1));
    expect(made()[0]!.body).toMatchObject({ team_id: "t1", title: "Crimson tickets" });
    await waitFor(() => expect(patched).toContainEqual({ is_completed: true }));
    await waitFor(() => expect(unseen.close).toHaveBeenCalled());
    expect(everythingIn(fileOf("t2"))).not.toContain("Crimson");
    expect(everythingIn(HOME)).not.toContain("Turquoise");
    expect(made()).toHaveLength(1);
});

test("a to-do that is half typed when the team changes is kept in its team", async () => {
    const first = await openApp();
    await first.todos.refresh();
    await act(async () => router.push("/todo?id=41"));
    await fireEvent.changeText(
        await screen.findByDisplayValue("Crimson errand"),
        "Crimson errand at noon"
    );
    todosDown = true;
    // Nothing closes the sheet first.
    await tap("/workspace/chat/gm/c-t2", "t2");
    await waitFor(() => expect(kept().teamId).toBe("t2"));
    todosDown = false;
    await connect("t1");
    await waitFor(() => expect(patched).toContainEqual({ title: "Crimson errand at noon" }));
    expect(seen(/Crimson/)).toEqual([]);
});

test("blocked people are the person's: they are blocked in the other team at once", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    await change("One");
    await chatOn("Crimson");
    const socket = await connect("t1");
    blocks = ["ben-t2"];
    await act(async () => socket.event("blocks.changed", {}));
    await until(async () => expect([...(await openNow()).safety.get().ids]).toEqual(["ben-t2"]));
    // Its own copy is from before, and nobody can be asked.
    online = false;
    await change("Two");
    await waitFor(() => expect(kept().teamId).toBe("t2"));
    expect([...(await openNow()).safety.get().ids]).toEqual(["ben-t2"]);
    // Kept there too, for a start of the app without a network.
    await until(async () =>
        expect(await (await openNow()).store.mark("safety")).toContain("ben-t2")
    );
});

test("what the filter does not take of a team that is not open stays in its chat, and is told", async () => {
    const first = await openApp();
    mockSends = false;
    await first.store.addUnsent({
        correlationId: "u1",
        channelId: "c-t1",
        parentId: null,
        body: [{ type: "paragraph", content: [{ type: "text", text: "Crimson words" }] }],
        bodyText: "Crimson words",
        createdAt: 1,
        failed: false,
    });
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    mockSends = true;
    mockRefuses = true;
    const unseen = await connect("t1");
    // It is not tried again, so nothing waits any more.
    await waitFor(() => expect(unseen.close).toHaveBeenCalled());
    await saysNotSent(1);
    const second = await openNow();
    expect(second.refusals.get("c-t1")).toBeNull();
    expect(second.chats.get().drafts).toEqual({});
    expect(everythingIn(fileOf("t2"))).not.toContain("Crimson");
    await change("One");
    await chatOn("Crimson");
    const again = await openNow();
    expect(again.chats.get().drafts).toEqual({});
    expect(await again.store.unsent()).toEqual([
        expect.objectContaining({ correlationId: "u1", failed: true }),
    ]);
});

test("the notes on the phone are one team's: the lists, and the copies to read", async () => {
    const first = await openApp();
    await first.notes.fresh(0);
    expect(await first.noteCopies.refresh("personal", "1")).toBe("kept");
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    const second = await openNow();
    expect(await second.noteCopies.refresh("personal", "2")).toBe("kept");
    expect(await second.noteCopies.read("personal", "1")).toBeNull();
    await act(async () => router.push("/notes"));
    expect(await screen.findByText("Turquoise plan")).toBeOnTheScreen();
    expect(seen(/Crimson/)).toEqual([]);
    expect(everythingIn(fileOf("t2"))).not.toContain("Crimson");
    expect(everythingIn(HOME)).not.toContain("Turquoise");
    online = false;
    await change("One");
    await chatOn("Crimson");
    const again = await openNow();
    expect(await again.noteCopies.read("personal", "1")).toMatchObject({ title: "Crimson plan" });
    expect(await again.noteCopies.read("personal", "2")).toBeNull();
});

test("the line with Undo, and the one after a report, go with their team", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    await act(async () => {
        offerUndo("Turquoise errand is done", () => {});
        showToast({ tone: "done", text: "Turquoise Ben is blocked" });
    });
    expect(seen(/Turquoise Ben is blocked/)).toHaveLength(1);
    await change("One");
    await chatOn("Crimson");
    expect(seen(/Turquoise/)).toEqual([]);
    const { result } = await renderHook(() => [useUndo(), useToast()]);
    expect(result.current).toEqual([null, null]);
});

test("a note that waits, and a file with it, go out to the team they were written in", async () => {
    const first = await openApp();
    online = false;
    await first.capture.change({ text: "Crimson to-do" });
    await first.capture.save(() => false);
    const picked = join(String(Paths.cache), "hours.pdf");
    mkdirSync(String(Paths.cache), { recursive: true });
    writeFileSync(picked, "%PDF-1.7");
    await first.outgoing.add("c-t1", [
        { uri: pathToFileURL(picked).href, name: "hours.pdf", mime: "application/pdf" },
    ]);
    const [file] = first.outgoing.chosen("c-t1");
    const place = fileURLToPath(first.outgoing.uri(file!.id)!);
    // Team two was never opened here, so it needs the network once.
    online = true;
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    if (!posted.some(({ path }) => path === TODOS)) await connect("t1");
    await waitFor(() => expect(posted.filter(({ path }) => path === TODOS)).toHaveLength(1));
    expect(posted.find(({ path }) => path === TODOS)!.body).toMatchObject({
        team_id: "t1",
        title: "Crimson to-do",
    });
    // The other team's tidying up does not take the file for one that nobody needs.
    expect(existsSync(place)).toBe(true);
    await change("One");
    await chatOn("Crimson");
    const again = await openNow();
    await waitFor(() => expect(again.outgoing.chosen("c-t1")).toHaveLength(1));
    expect(again.outgoing.uri(again.outgoing.chosen("c-t1")[0]!.id)).not.toBeNull();
});

test("a sign-out leaves nothing of any of three teams", async () => {
    await openApp();
    for (const [team, name] of [
        ["t2", "Two"],
        ["t3", "Three"],
    ] as const) {
        await change(name);
        await connect(team);
        await chatOn(WORDS[team]!);
        const data = await openNow();
        await data.store.setDraft(`c-${team}`, "typed");
        const picked = join(String(Paths.cache), `${team}.pdf`);
        writeFileSync(picked, "%PDF-1.7");
        await data.outgoing.add(`c-${team}`, [
            { uri: pathToFileURL(picked).href, name: "a.pdf", mime: "application/pdf" },
        ]);
    }
    expect(files.size).toBe(3);
    expect(new Directory(Paths.document, "outgoing-teams").list()).toHaveLength(2);

    await act(async () => router.push("/account"));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));
    expect(alert.mock.calls[0]![1]).toMatch(/^Everything of your teams on this phone/);
    await act(async () => session.signOut());
    expect(files.size).toBe(0);
    // The number of this installation says nothing about a person.
    expect([...store().values.keys()]).toEqual(["genosDeviceId"]);
    for (const folder of ["outgoing", "outgoing-teams"]) {
        expect(new Directory(Paths.document, folder).exists).toBe(false);
    }
    expect(await screen.findByText("Sign in to Genos")).toBeOnTheScreen();
});

test("a team never opened on this phone needs a connection, and the open one stays", async () => {
    await openApp();
    online = false;
    await change("Two");
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Two did not open",
        "It was not opened on this phone before, so it needs a connection.",
    ]);
    expect(kept().teamId).toBe("t1");
    expect(seen(/Crimson chat/)).not.toEqual([]);
    expect([...files.keys()]).toEqual([HOME]);
});

test("a phone that cannot keep the change goes back to the team that was open", async () => {
    await openApp();
    store().failingWrites.add(SESSION_KEYS.account);
    try {
        await change("Two");
        await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
        expect(alert.mock.calls[0]![1]).toBe("The phone could not save the change. Try again.");
        await chatOn("Crimson");
        expect(kept().teamId).toBe("t1");
    } finally {
        store().failingWrites.clear();
    }
});

test("the copy of a team the person is not in any more goes, with what waits in it", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    await change("One");
    await chatOn("Crimson");
    mine = ["t1", "t3"];
    await act(async () => void (await (await openNow()).teams.refresh()));
    await waitFor(() => expect([...files.keys()]).toEqual([HOME]));
    // An answer that names no team at all is not believed.
    mine = [];
    await act(async () => void (await (await openNow()).teams.refresh()));
    expect((await openNow()).teams.get()).toHaveLength(2);
});

test("the faces kept for notifications go when a team is left, and not before", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    await change("One");
    await chatOn("Crimson");
    mockFacesRemoved.mockClear();
    await act(async () => void (await (await openNow()).teams.refresh()));
    expect(mockFacesRemoved).not.toHaveBeenCalled();
    mine = ["t1", "t3"];
    await act(async () => void (await (await openNow()).teams.refresh()));
    await waitFor(() => expect(mockFacesRemoved).toHaveBeenCalled());
    // Before the team's copy goes: an app that is ended between the two would not look again.
    expect(mockFacesRemoved.mock.calls[0]![0]).toContain(fileOf("t2"));
});

test("what comes of another team's chat is not kept in the open team", async () => {
    await openApp();
    await chatOn("Crimson");
    const socket = await connect("t1");
    const { store } = await openNow();
    await act(async () => {
        socket.event("message.created", { ...line("Turquoise", "c-t2"), id: "theirs" });
        socket.event("message.created", { ...line("Crimson", "c-t1"), id: "ours" });
    });
    await until(async () =>
        expect((await store.messages("c-t1")).map((one) => one.id)).toContain("ours")
    );
    expect(await store.messages("c-t2")).toEqual([]);
});

test("what arrives for a chat the list gets only afterwards is on the phone too", async () => {
    await openApp();
    await chatOn("Crimson");
    const socket = await connect("t1");
    const { store } = await openNow();
    newChats = ["c-t4"];
    await act(async () => {
        socket.event("message.created", { ...line("Indigo", "c-t4"), id: "first" });
    });
    await until(async () => expect(await store.messages("c-t4")).toHaveLength(1));
});

test("with one team there is nothing to change, and Account says what it always said", async () => {
    mine = ["t1"];
    await openApp();
    await act(async () => router.push("/account"));
    await screen.findByText("One");
    expect(screen.queryByText("About this team")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(alert.mock.calls[0]![1]).toMatch(/^Messages and notes that were not sent yet/);
    expect([...files.keys()]).toEqual([HOME]);
    expect(kept().homeTeamId).toBeUndefined();
});

test("a team whose copy cannot be opened leads back to the one that was open", async () => {
    await openApp();
    // As on a full phone: the first thing written for the new team fails, the open one works.
    const leave = jest.spyOn(session, "changeTeam").mockImplementationOnce(async (id) => {
        leave.mockRestore();
        await session.changeTeam(id);
        trouble.with = /FROM chat/;
        const stop = session.subscribe(() => {
            trouble.with = null;
            stop();
        });
    });
    try {
        await change("Two");
        await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    } finally {
        trouble.with = null;
    }
    expect(alert.mock.calls[0]![0]).toBe("Two did not open");
    await chatOn("Crimson");
    expect(kept().teamId).toBe("t1");
    expect(seen(/^Account, One$/)).toEqual([]);
    expect(screen.getAllByLabelText("Account, One").length).toBeGreaterThan(0);
});

test("the way back is known at a start with no network, right after the first change", async () => {
    await openApp();
    await change("Two");
    await waitFor(() => expect(kept().teamId).toBe("t2"));
    // It never gets as far as asking for its own list of teams.
    online = false;
    expect(await (await openNow()).store.mark("my-teams")).toContain("One");
});

test("what was read in the last moment before the change is told", async () => {
    const first = await openApp();
    await until(async () => expect(await first.store.messages("c-t1")).toHaveLength(1));
    mockReads.length = 0;
    await act(async () => router.push("/account"));
    await fireEvent.press(await screen.findByRole("button", { name: /^Team/ }));
    const two = await screen.findByRole("button", { name: /^Two/ });
    first.reads!.seen(line("Crimson", "c-t1") as never);
    await fireEvent.press(two);
    await connect("t2");
    await connect("t1");
    await waitFor(() => expect(mockReads).toContainEqual({ team: "t1", upTo: "m-c-t1" }));
});

test("who is taken out of the open team goes to another one, and nothing of that is lost", async () => {
    await openApp();
    await change("Two");
    await connect("t2");
    await chatOn("Turquoise");
    await (await openNow()).store.setDraft("c-t2", "typed in two");
    await change("One");
    await chatOn("Crimson");
    mine = ["t2", "t3"];
    await act(async () => void (await (await openNow()).teams.refresh()));
    await chatOn("Turquoise");
    expect(kept().teamId).toBe("t2");
    expect((await openNow()).chats.get().drafts).toEqual({ "c-t2": "typed in two" });
    await connect("t2");
    await waitFor(() => expect([...files.keys()]).toEqual([fileOf("t2")]));
});

describe("a tapped notification", () => {
    test("while another team opens is followed after that", async () => {
        await openApp();
        await change("Two");
        await tap("/workspace/chat/gm/c-t3", "t3");
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t3"));
        expect(kept().teamId).toBe("t3");
        expect(alert).not.toHaveBeenCalled();
    });

    test("of another team's chat opens it there", async () => {
        await openApp();
        await tap("/workspace/chat/gm/c-t2", "t2");
        await connect("t2");
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t2"));
        expect(await screen.findByText("Turquoise line")).toBeOnTheScreen();
        expect(seen(/Crimson/)).toEqual([]);
        expect(kept().teamId).toBe("t2");
        // And back is that team's list, not the one before.
        await act(async () => router.back());
        await chatOn("Turquoise");
    });

    test("of another team's task or inbox changes the team too", async () => {
        await openApp();
        await tap("/workspace/tasks/project/3/task/57", "t2");
        await waitFor(() => expect(screen).toHavePathname("/task/57"));
        expect(kept().teamId).toBe("t2");
    });

    test("of a chat that is in the open team's list too opens it here", async () => {
        await openApp();
        await tap("/workspace/chat/dm/c-t1", "t2");
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t1"));
        expect(kept().teamId).toBe("t1");
    });

    test("from a server that does not say the team is looked up", async () => {
        channel = { id: "c-t2", teamId: "t2" };
        await openApp();
        await tap("/workspace/chat/gm/c-t2");
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t2"));
        expect(kept().teamId).toBe("t2");
        // Nobody can say: it opens here, as before.
        channel = null;
        await tap("/workspace/chat/gm/c-t9");
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t9"));
        expect(kept().teamId).toBe("t2");
    });

    test("of a team the person is not in says so, and nothing changes", async () => {
        await openApp();
        await tap("/workspace/chat/gm/c-t7", "t7");
        await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
        expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
            "The other team did not open",
            "You are not in this team any more.",
        ]);
        expect(screen).toHavePathname("/");
        expect(kept().teamId).toBe("t1");
    });

    test("that starts the app opens in its team", async () => {
        // The app was closed: only the key store knows who is signed in.
        await store().set(SESSION_KEYS.renewalToken, "r1");
        await store().set(SESSION_KEYS.account, JSON.stringify(account));
        const token = jest.spyOn(session, "accessToken").mockResolvedValue("a1");
        const content = { data: { url: "/workspace/chat/gm/c-t2", team: "t2" } };
        mockTapped = { notification: { request: { content } } };
        await renderRouter("./src/app", { initialUrl: "/" });
        await waitFor(() => expect(screen).toHavePathname("/chat/c-t2"));
        expect(await screen.findByText("Turquoise line")).toBeOnTheScreen();
        expect(kept()).toMatchObject({ teamId: "t2", homeTeamId: "t1" });
        token.mockRestore();
    });

    test("of a team never opened here says that it needs a connection", async () => {
        await openApp();
        online = false;
        await tap("/workspace/chat/gm/c-t2", "t2");
        await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
        expect(alert.mock.calls[0]![0]).toBe("Two did not open");
        expect(screen).toHavePathname("/");
        expect(kept().teamId).toBe("t1");
    });
});

describe("a link of the website", () => {
    const SITE = "https://genosai.dev";
    /** From another app: the router follows what comes back. */
    const outside = (path: string) =>
        act(async () => {
            const route = redirectSystemPath({ path: `${SITE}${path}`, initial: false });
            if (route) router.push(route);
        });
    const inMessage = (path: string) => act(async () => openAddress(`${SITE}${path}`));
    const lookups = () =>
        mockFetch.mock.calls
            .map(([address]) => new URL(address).pathname)
            .filter((path) => /channels\/[^/]+\/$|tasks\/cards|role\/check/.test(path));

    const task = "/workspace/tasks/project/3/task/57";
    const note = "/workspace/notes/my/9";
    test.each([
        ["a chat, from outside", outside, "/workspace/chat/gm/c-t2", "/chat/c-t2"],
        ["a chat, in a message", inMessage, "/workspace/chat/gm/c-t2", "/chat/c-t2"],
        ["a task, from outside", outside, task, "/task/57"],
        ["a task, in a message", inMessage, task, "/task/57"],
        ["a note, from outside", outside, note, "/note/9"],
        ["a note, in a message", inMessage, note, "/note/9"],
    ])("of another team opens there: %s", async (_, open, path, there) => {
        channel = { id: "c-t2", teamId: "t2" };
        teamOfThing = "t2";
        await openApp();
        await open(path);
        await connect("t2");
        await waitFor(() => expect(screen).toHavePathname(there));
        expect(kept().teamId).toBe("t2");
        // And back is that team, not the one before.
        await act(async () => router.back());
        await chatOn("Turquoise");
        expect(seen(/Crimson/)).toEqual([]);
        expect(alert).not.toHaveBeenCalled();
    });

    test("a note that is named in a message opens in its team", async () => {
        teamOfThing = "t2";
        await openApp();
        const chip = targetOf({
            text: "#Plan",
            link: { screen: "note", id: "9", kind: "personal" },
        });
        await act(async () => chip!());
        await connect("t2");
        await waitFor(() => expect(screen).toHavePathname("/note/9"));
        expect(kept().teamId).toBe("t2");
    });

    test("what the phone has of the open team opens at once, and nobody is asked", async () => {
        const data = await openApp();
        await waitFor(() => expect(data.notes.get().value?.notes).toHaveLength(1));
        mockFetch.mockClear();
        await inMessage("/workspace/chat/gm/c-t1");
        expect(screen).toHavePathname("/chat/c-t1");
        await inMessage("/workspace/notes/my/1");
        expect(screen).toHavePathname("/note/1");
        expect(lookups()).toEqual([]);
        expect(kept().teamId).toBe("t1");
    });

    test("with one team nobody is asked, and the router follows it as before", async () => {
        mine = ["t1"];
        await openApp();
        mockFetch.mockClear();
        for (const path of ["/workspace/chat/gm/c-t9", note]) {
            const address = `${SITE}${path}`;
            expect(redirectSystemPath({ path: address, initial: false })).not.toBeNull();
        }
        await inMessage("/workspace/chat/gm/c-t9");
        expect(screen).toHavePathname("/chat/c-t9");
        expect(posted.map(({ path }) => path)).not.toContain(ROLE);
    });

    test.each([
        ["the server does not say it", undefined],
        ["it is one the person is not in", "t7"],
        ["it is the open one", "t1"],
    ])("opens here when %s", async (_, team) => {
        teamOfThing = team;
        await openApp();
        await inMessage(task);
        await waitFor(() => expect(screen).toHavePathname("/task/57"));
        await outside(note);
        await waitFor(() => expect(screen).toHavePathname("/note/9"));
        expect(kept().teamId).toBe("t1");
        expect(alert).not.toHaveBeenCalled();
    });

    test("opens here with no network, and when the answer takes too long", async () => {
        await openApp();
        online = false;
        await inMessage(task);
        await waitFor(() => expect(screen).toHavePathname("/task/57"));
        online = true;
        const slow = (address: string) =>
            address.includes(ROLE) ? new Promise<never>(() => {}) : null;
        const usual = mockFetch.getMockImplementation()!;
        mockFetch.mockImplementation((address, init) => slow(address) ?? usual(address, init));
        await inMessage(note);
        await act(async () => void (await jest.advanceTimersByTimeAsync(2_900)));
        expect(screen).toHavePathname("/task/57");
        await act(async () => void (await jest.advanceTimersByTimeAsync(200)));
        await waitFor(() => expect(screen).toHavePathname("/note/9"));
        mockFetch.mockImplementation(usual);
        expect(kept().teamId).toBe("t1");
    });

    test("of a team that was joined since the app was opened is found too", async () => {
        teamOfThing = "t4";
        await openApp();
        mine = [...mine, "t4"];
        await inMessage(task);
        await waitFor(() => expect(kept().teamId).toBe("t4"));
        await waitFor(() => expect(screen).toHavePathname("/task/57"));
    });

    test("that starts the app opens in its team", async () => {
        teamOfThing = "t2";
        await store().set(SESSION_KEYS.renewalToken, "r1");
        await store().set(SESSION_KEYS.account, JSON.stringify(account));
        const token = jest.spyOn(session, "accessToken").mockResolvedValue("a1");
        await renderRouter("./src/app", { initialUrl: `${SITE}${task}` });
        await waitFor(() => expect(kept().teamId).toBe("t2"));
        await waitFor(() => expect(screen).toHavePathname("/task/57"));
        token.mockRestore();
    });

    test("an invitation shows its team, and only a tap joins it", async () => {
        await openApp();
        await outside("/accept-invite?token=abc");
        await waitFor(() => expect(screen).toHavePathname("/join-team"));
        expect(await screen.findByLabelText("Four, You are invited")).toBeOnTheScreen();
        expect(posted.map(({ path }) => path).join()).not.toMatch(/accept/);
        expect(kept().teamId).toBe("t1");
    });
});

test("a team that was just created opens in the place of the one before", async () => {
    await openApp();
    await act(async () => router.push("/join-team"));
    await fireEvent.press(await screen.findByRole("button", { name: "Create" }));
    await fireEvent.changeText(screen.getByLabelText("Team name"), "Four");
    await fireEvent.press(screen.getByRole("button", { name: "Create team" }));
    await connect("t4");
    await chatOn("Indigo");
    expect(kept().teamId).toBe("t4");
    expect(seen(/Crimson/)).toHaveLength(0);
    expect(alert).not.toHaveBeenCalled();
});
