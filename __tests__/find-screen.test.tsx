import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { type IKeyboardState, useKeyboardState } from "react-native-keyboard-controller";

import { type DataState, useDataState } from "@/features/data/data";
import { findParts } from "@/features/find/find-parts";
import { FindScreen } from "@/features/find/find-screen";
import { type Api, ApiError, type PatchApi } from "@shared/api";
import type { RefWords } from "@shared/body";
import { type Chat, createChats } from "@shared/chats";
import type { Scope } from "@shared/find";
import type { Message } from "@shared/messages";
import type { NoteLists, NoteRow } from "@shared/notes";
import { createPresence, type Presence } from "@shared/presence";
import { createSearch } from "@shared/search";
import type { TaskRow } from "@shared/task-server";
import type { ShownTodo } from "@shared/todos";

const mockPush = jest.fn();
const mockRouter = { push: mockPush, navigate: mockPush };
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        useRouter: () => mockRouter,
        get router() {
            return mockRouter;
        },
        useNavigation: () => ({ addListener: () => () => {} }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
        Stack: {
            Screen: () => null,
            SearchBar: jest.requireActual("./helpers/search-bar").MockSearchBar,
        },
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 62, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
jest.mock("@/features/capture/use-capture", () => ({
    ...jest.requireActual("@/features/capture/use-capture"),
    useCapture: () => null,
}));

const START = Date.now();
const message = (id: string, minutesAgo: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START - minutesAgo * 60_000).toISOString();
    return {
        id: `${id}-${minutesAgo}`,
        channelId: id,
        seq: 1_000 - minutesAgo,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben Okafor" },
        body: [{ type: "paragraph", content: [{ type: "text", text: `Text of ${id}` }] }],
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const chat = (id: string, minutesAgo: number): Chat => ({
    id,
    kind: 2,
    title: `Chat ${id}`,
    unreadCount: 0,
    latestMessage: message(id, minutesAgo),
    tsCreated: new Date(START).toISOString(),
});
const task = (number: number, title: string, over: Partial<TaskRow> = {}): TaskRow => ({
    id: String(number),
    displayId: `KSK-${number}`,
    title,
    status: "Open",
    customStatus: null,
    priority: null,
    assignee: null,
    due: null,
    parentId: null,
    projectId: 1,
    projectName: "Kiosk",
    isMilestone: false,
    milestoneId: null,
    ...over,
});
const note = (id: string, title: string): NoteRow => ({
    id,
    kind: "personal",
    section: "mine",
    title,
    folder: null,
    parent: null,
    place: "Meetings",
    at: START,
});
const todo = (id: string, title: string): ShownTodo =>
    ({
        id,
        key: id,
        day: "2026-01-05",
        title,
        notes: null,
        done: false,
    }) as unknown as ShownTodo;

/** What the device and the server have. Nothing there, unless a test says so. */
const kept = {
    messages: [] as Message[],
    broken: false,
    pages: [] as { key: string; value: unknown }[],
    notes: null as NoteLists | null,
    todos: [] as ShownTodo[],
    marks: new Map<string, string>(),
    /** For each route: what it answers. Null: the build has no server. */
    server: null as null | {
        messages?: () => unknown;
        search?: (body: Record<string, unknown>) => unknown;
        byId?: () => unknown;
    },
};

const lists: ReturnType<typeof createChats>[] = [];
const seen: Presence[] = [];
afterEach(() => {
    lists.splice(0).forEach((list) => list.stop());
    seen.splice(0).forEach((presence) => presence.stop());
});
beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(kept, {
        messages: [],
        broken: false,
        pages: [],
        notes: null,
        todos: [],
        marks: new Map(),
        server: null,
    });
});

const nothing = () => () => {};

async function open(scope: Scope, chats: Chat[] = [chat("a", 5), chat("b", 6)]) {
    const list = createChats({
        store: {
            chats: async () => [],
            drafts: async () => ({}),
            setDraft: async () => {},
            putChats: async () => {},
            mark: async () => null,
            setMark: async () => {},
            unreadAfter: async () => null,
        },
        api: {
            get: async (path: string) => {
                if (path === "/api/v3/pins/") return { pins: [] };
                if (path === "/api/v2/user/notification-preferences/") return { muted_chats: [] };
                return { channels: chats };
            },
        } as unknown as Api,
        userId: "me",
        teamId: "t",
    });
    lists.push(list);
    const presence = createPresence();
    seen.push(presence);
    const api =
        kept.server &&
        ({
            post: async (_: string, body: Record<string, unknown>) => {
                const answer = body.per_message
                    ? kept.server?.messages
                    : () => kept.server?.search?.(body);
                return (await answer?.()) ?? { results: [] };
            },
            get: async (path: string) => {
                if (path !== "/api/v2/search/taskByDisplayId/") return {};
                return kept.server?.byId?.();
            },
        } as unknown as Api);
    const store = {
        mark: async (key: string) => kept.marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void kept.marks.set(key, value),
        taskPages: async () => kept.pages,
    };
    const search = (refs: RefWords, channelId?: string) =>
        createSearch({
            store: {
                byIds: async (ids) => kept.messages.filter((m) => ids.includes(m.id)),
                find: async () => {
                    if (kept.broken) throw new Error("busy");
                    return kept.messages;
                },
                oldest: async () => ({ id: null, end: true }),
                addOlder: async () => true,
            },
            api,
            teamId: "t",
            channelId,
            refs,
        });
    const todos = { status: "ready", todos: kept.todos, tags: [], repeats: [] };
    const notes = { status: "ready", value: kept.notes, asOf: START };
    const state = {
        status: "ready",
        data: {
            chats: list,
            presence,
            search,
            store,
            starter: {
                people: async () => [
                    { userId: "clara", name: "Clara Lind", detail: "Design", external: false },
                ],
            },
            todos: { get: () => todos, subscribe: nothing, watch: nothing },
            notes: { get: () => notes, subscribe: nothing, fresh: async () => null },
            find: findParts({
                store,
                api: api as PatchApi | null,
                teamId: "t",
                userId: "me",
                onError: () => {},
            }),
        },
    } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await render(<FindScreen start={scope} />);
    await act(() => list.refresh());
    return list;
}

const field = () => screen.getByLabelText("Chats, tasks, notes, to-dos");
const wait = () => act(async () => void (await new Promise((done) => setTimeout(done, 550))));
const type = async (text: string) => {
    await fireEvent.changeText(field(), text);
    await wait();
};
/** What the rows say, without the chips and the links. */
const rows = () =>
    screen
        .getAllByRole("button")
        .map((row) => String(row.props.accessibilityLabel ?? ""))
        .filter(Boolean);
const headings = () => screen.queryAllByRole("header").map((one) => one.props.accessibilityLabel);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

const tasksOnDevice = () => {
    kept.pages = [
        { key: "mine", value: [task(7, "Print tickets"), task(9, "Kiosk tickets")] },
        { key: "projects", value: [{ id: 1, name: "Kiosk" }] },
    ];
};

test("before anything is typed: the favorites, then what was opened lately, of the chip's kind", async () => {
    tasksOnDevice();
    kept.notes = { notes: [note("3", "Opening day")], folders: [], recent: [] };
    kept.marks.set(
        "recent",
        JSON.stringify([
            { kind: "task", id: "7" },
            { kind: "chat", id: "a" },
            { kind: "chat", id: "left" },
            { kind: "note", id: "3", noteKind: "personal" },
            { kind: "task", id: "unknown" },
        ])
    );
    kept.marks.set("favorites", JSON.stringify([{ kind: "project", id: "1", title: "" }]));
    await open("all");
    expect(headings()).toEqual(["Favorites", "Recent"]);
    const shown = rows().join("|");
    expect(shown).toContain("Kiosk. Project");
    expect(shown).toContain("Print tickets. Open. KSK-7 · Kiosk");
    expect(shown).toContain("Opening day. Note. Meetings");
    expect(shown).toMatch(/Chat a\. /);
    await press(/^Print tickets/);
    expect(mockPush).toHaveBeenLastCalledWith("/task/7");
    await press(/^Opening day/);
    expect(mockPush).toHaveBeenLastCalledWith("/note/3?kind=personal");

    await press("Notes");
    expect(headings()).toEqual(["Recent"]);
    expect(rows().join("|")).not.toContain("Print tickets");
});

test("with nothing yet, it says what can be searched", async () => {
    await open("all");
    expect(screen.getByText("Search chats, tasks, notes and to-dos")).toBeOnTheScreen();
});

test("the device's finds of every kind, at once", async () => {
    tasksOnDevice();
    kept.notes = { notes: [note("3", "Ticket prices")], folders: [], recent: [] };
    kept.todos = [todo("5", "Order ticket paper")];
    await open("all", [chat("tickets", 5)]);
    await fireEvent.changeText(field(), "ticket");
    expect(headings()).toEqual(["Chats", "Tasks", "Notes", "To-Do"]);
    await press(/^Order ticket paper/);
    expect(mockPush).toHaveBeenLastCalledWith("/todo?id=5");
});

test("what only the server has comes after the phone's finds, which stay where they are", async () => {
    tasksOnDevice();
    let answered = () => {};
    const search = jest.fn((_: Record<string, unknown>) => ({
        results: [
            { entity_type: "task", task_id: "9", title: "Kiosk tickets" },
            {
                entity_type: "note",
                note_id: "4",
                note_type: "task",
                title: "Launch plan",
                snippet: "Where the tickets are printed",
                matched_terms: ["tickets"],
            },
        ],
    }));
    kept.messages = [message("a", 30, { body: [] })];
    kept.server = {
        messages: () => new Promise((done) => (answered = () => done({ results: [] }))),
        search,
    };
    await open("all");
    await type("tickets");
    const before = rows();
    expect(headings()).not.toContain("More results");
    await act(async () => answered());
    await wait();
    expect(headings().at(-1)).toBe("More results");
    expect(rows().slice(0, before.length)).toEqual(before);
    // The task that the phone has is not listed twice.
    expect(rows().filter((label) => label.startsWith("Kiosk tickets"))).toHaveLength(1);
    expect(rows().at(-1)).toContain("Launch plan. Note.");
    // Words only: no AI is asked.
    expect(search.mock.calls[0]![0]).toMatchObject({
        use_vector: false,
        entity_types: ["task", "milestone", "note", "note_folder", "todo"],
    });
});

test("a task's id finds the task: in a place that is kept for it until the server answers", async () => {
    let answered = (_: unknown) => {};
    kept.server = { byId: () => new Promise((done) => (answered = done)) };
    await open("tasks");
    await type("KSK-40");
    expect(screen.getByText("Looking for KSK-40…")).toBeOnTheScreen();
    await act(async () =>
        answered({ taskId: 40, displayId: "KSK-40", title: "Old task", status: { status: "WIP" } })
    );
    await press(/^Old task\. In progress\. KSK-40/);
    expect(mockPush).toHaveBeenLastCalledWith("/task/40");
});

test("an id that names no task says so; one the phone has is there at once", async () => {
    tasksOnDevice();
    kept.server = {
        byId: () => {
            throw new ApiError("not-found", 404, true);
        },
    };
    await open("all");
    await type("KSK-99");
    expect(screen.getByText("No task with the ID KSK-99")).toBeOnTheScreen();
    await fireEvent.changeText(field(), "ksk-7");
    expect(rows().join("|")).toContain("Print tickets");
    expect(screen.queryByText(/KSK-99|Looking for/)).toBeNull();
});

test("only a few of each kind among all, and the rest under their chip", async () => {
    kept.pages = [
        { key: "mine", value: Array.from({ length: 8 }, (_, i) => task(i + 1, `Ticket ${i}`)) },
    ];
    await open("all");
    await type("ticket");
    expect(rows().filter((label) => label.startsWith("Ticket"))).toHaveLength(5);
    await press("Show all 8");
    expect(screen.getByRole("button", { name: "Tasks" })).toBeSelected();
    expect(rows().filter((label) => label.startsWith("Ticket"))).toHaveLength(8);
});

test("chats by their name and messages by their words; a result opens at the message", async () => {
    kept.messages = [
        message("a", 30, { bodyText: "Text of a" }),
        message("b", 40, { isThreadReply: true, threadRootId: "root" }),
    ];
    await open("chats");
    await type("text");
    expect(headings()).toEqual(["Messages"]);
    await press(/^Chat a\. Group chat\. Ben: Text of a/);
    expect(mockPush).toHaveBeenLastCalledWith("/chat/a?messageId=a-30");
    await press(/^Chat b\. Group chat\. Ben: Text of b\. In a reply/);
    expect(mockPush).toHaveBeenLastCalledWith("/chat/b/thread/root?messageId=b-40");

    kept.messages = [];
    await type("chat A");
    expect(headings()).toEqual(["Chats"]);
    await press(/^Chat a/);
    expect(mockPush).toHaveBeenLastCalledWith("/chat/a");
});

test("many chats fit: a few first, and all of them on request", async () => {
    await open(
        "chats",
        Array.from({ length: 9 }, (_, i) => chat(`n${i}`, i))
    );
    await type("chat");
    const chats = () => rows().filter((label) => label.startsWith("Chat n"));
    expect(chats()).toHaveLength(4);
    await press("Show all 9");
    expect(chats()).toHaveLength(9);
});

test("nothing found says what was looked for, also in Japanese letters", async () => {
    await open("all");
    await fireEvent.changeText(field(), "印刷会社");
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    await type("印刷会社");
    expect(screen.getByText("Nothing found for “印刷会社”")).toBeOnTheScreen();
});

test("no answer from the server: it says where it looked, and can try again", async () => {
    let up = false;
    kept.messages = [message("a", 30)];
    const answer = () => {
        if (!up) throw new ApiError("server", 503);
        return { results: [{ chat_id: "x", message_id: "m", title: "Old", snippet: "text" }] };
    };
    kept.server = { messages: answer };
    await open("chats");
    await type("text");
    expect(
        screen.getByText("Genos didn’t answer. Only this iPhone was searched.")
    ).toBeOnTheScreen();
    expect(rows().some((label) => label.startsWith("Chat a"))).toBe(true);
    up = true;
    await press("Try again");
    await wait();
    expect(screen.queryByText(/Only this iPhone/)).toBeNull();
    expect(rows().at(-1)).toMatch(/^Old\. text/);
});

test("what is found ends above the keyboard", async () => {
    const state = { height: 336, isVisible: true } as IKeyboardState;
    const keyboard = jest.mocked(useKeyboardState);
    const closed = keyboard.getMockImplementation();
    await open("chats");
    await type("chat");
    const list = () => screen.getByTestId("find-results").props;
    expect(list().contentInset).toEqual({ bottom: 34 });
    keyboard.mockImplementation((select) => select!(state));
    await type("chats");
    keyboard.mockImplementation(closed);
    expect(list().contentInset).toEqual({ bottom: 336 });
    expect(list().automaticallyAdjustKeyboardInsets).toBeFalsy();
});

test("a search that is not complete says so, and can be tried again", async () => {
    const speak = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
    kept.server = { search: () => ({ results: [], degraded: true }) };
    await open("notes");
    await type("text");
    expect(
        screen.getByText("Genos couldn’t search everything. Some results may be missing.")
    ).toBeOnTheScreen();
    expect(speak).toHaveBeenLastCalledWith("Nothing found for “text” in Notes", { queue: true });
    kept.server.search = () => ({ results: [] });
    await press("Try again");
    await wait();
    expect(screen.queryByText(/couldn’t search everything/)).toBeNull();
    speak.mockRestore();
});

test("offline it says so, and asks again when there is a connection", async () => {
    const asked = jest.fn(() => {
        throw new ApiError("offline");
    });
    kept.server = { messages: asked };
    const chats = await open("chats");
    await act(async () => {
        chats.onDropped();
        chats.onOffline();
    });
    await type("text");
    expect(screen.getByText("Offline. Only this iPhone was searched.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
    await act(async () => void (await chats.onConnected()));
    await wait();
    expect(asked).toHaveBeenCalledTimes(2);
});

test("all the chats of a name, asked for among all kinds, are all there", async () => {
    await open(
        "all",
        Array.from({ length: 9 }, (_, i) => chat(`n${i}`, i))
    );
    await type("chat");
    const chats = () => rows().filter((label) => label.startsWith("Chat n"));
    expect(chats()).toHaveLength(3);
    await press("Show all 9");
    expect(screen.getByRole("button", { name: "Chats" })).toBeSelected();
    expect(chats()).toHaveLength(9);
});

test("people are a kind of their own: by name, a tap away from their page", async () => {
    const speak = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
    await open("all");
    await fireEvent.press(screen.getByRole("button", { name: "People" }));
    await act(async () => {});
    await type("cla");
    // Not "nothing found" over a list that has somebody.
    expect(speak).not.toHaveBeenCalledWith("Nothing found for “cla” in People", expect.anything());
    speak.mockRestore();
    await fireEvent.press(screen.getByRole("button", { name: /^Clara Lind/ }));
    expect(mockRouter.push).toHaveBeenLastCalledWith(expect.stringMatching(/^\/person\//));
});
