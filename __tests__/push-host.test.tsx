/** Notifications in the running app, with the app's own routes and a phone that is played. */
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { renderRouter, screen } from "expo-router/testing-library";
import { AppState } from "react-native";

import { session } from "@/features/session/session";
import { HEARTBEAT_PATH, PUSH_PATH } from "@/features/push/push";
import { SESSION_KEYS } from "@shared/session";

jest.mock("@/platform/database", () => ({
    openDatabase: async () => ({
        run: async () => {},
        all: async () => [],
        transaction: async () => {},
        close: async () => {},
    }),
    databases: () => [],
    removeDatabase: async () => {},
    removeDatabases: async () => {},
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const mockPhone = {
    permission: jest.fn(async () => "undetermined"),
    ask: jest.fn(async () => "granted"),
    address: jest.fn(async () => ({ token: "ab", environment: "sandbox", bundleId: "x" })),
    key: jest.fn(async () => "the-key"),
    forget: jest.fn(async () => {}),
    setBadge: jest.fn(async () => {}),
};
jest.mock("@/platform/push", () => ({
    pushBuilt: true,
    phone: mockPhone,
    tapWaits: () => false,
}));

const mockSent: [string, string, any][] = [];
jest.mock("@/features/session/session", () => {
    const real = jest.requireActual("@/features/session/session");
    const answer = (method: string) =>
        jest.fn(async (path: string, ...rest: unknown[]) => {
            const body = method === "DELETE" ? rest[1] : rest[0];
            mockSent.push([method, path, body]);
            return path === "/api/v2/app/push/" && method === "GET" ? { enabled: true } : {};
        });
    return {
        ...real,
        api: {
            get: answer("GET"),
            post: answer("POST"),
            put: answer("PUT"),
            delete: answer("DELETE"),
        },
    };
});

// What the two lists say and when the server last answered them: played, as a server would.
const mockLists = {
    now: {
        chats: 0,
        inbox: 0,
        chatsAsOf: null as number | null,
        inboxAsOf: null as number | null,
    },
    told: new Set<() => void>(),
};
function answered(change: Partial<typeof mockLists.now>) {
    mockLists.now = { ...mockLists.now, ...change };
    mockLists.told.forEach((tell) => tell());
}
const mockList = (field: keyof typeof mockLists.now) => () =>
    jest.requireActual("react").useSyncExternalStore(
        (tell: () => void) => {
            mockLists.told.add(tell);
            return () => mockLists.told.delete(tell);
        },
        () => mockLists.now[field]
    );
jest.mock("@/features/chats/use-chats", () => ({
    ...jest.requireActual("@/features/chats/use-chats"),
    useUnreadChats: mockList("chats"),
    useChatsAsOf: mockList("chatsAsOf"),
}));
jest.mock("@/features/inbox/use-inbox", () => ({
    ...jest.requireActual("@/features/inbox/use-inbox"),
    useInboxCount: mockList("inbox"),
    useInboxAsOf: mockList("inboxAsOf"),
}));

let mockHandler: any = null;
let mockTapped: any = null;
jest.mock("expo-notifications", () => ({
    DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
    setNotificationHandler: (handler: unknown) => (mockHandler = handler),
    useLastNotificationResponse: () => mockTapped,
    clearLastNotificationResponse: () => (mockTapped = null),
}));

const tap = (url: string, actionIdentifier = "expo.modules.notifications.actions.DEFAULT") => ({
    actionIdentifier,
    notification: { request: { identifier: "n1", content: { data: { url } } } },
});
const about = (url: string) => mockHandler.handleNotification(tap(url).notification);
const posted = (path: string) =>
    mockSent.filter(([method, to]) => method === "POST" && to === path).map(([, , body]) => body);

async function start(path: string) {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await keyStore.set(SESSION_KEYS.renewalToken, "test-renewal-0");
    await keyStore.set(
        SESSION_KEYS.account,
        '{"userId":"u","teamId":"t","name":"Sample","email":"s@example.com"}'
    );
    await renderRouter("./src/app", { initialUrl: path });
    // A tap is followed after the first render, and the clock of these tests stands.
    await act(async () => void jest.advanceTimersByTime(100));
    await act(async () => void jest.advanceTimersByTime(100));
}

beforeEach(() => {
    answered({ chats: 0, inbox: 0, chatsAsOf: null, inboxAsOf: null });
    mockSent.length = 0;
    mockTapped = null;
    jest.clearAllMocks();
});

test("a tap that starts the app opens the thread, and the permission is asked in a chat", async () => {
    mockTapped = tap("/workspace/chat/gm/chat-1/thread/root-1");
    await start("/inbox");
    expect(screen).toHavePathname("/chat/chat-1/thread/root-1");
    expect(mockPhone.ask).toHaveBeenCalledTimes(1);
    expect(posted(PUSH_PATH)).toEqual([expect.objectContaining({ token: "ab", key: "the-key" })]);
    expect(posted(HEARTBEAT_PATH).at(-1)).toEqual(
        expect.objectContaining({ surface: "thread:root-1" })
    );
    // What is being read is not shown again; anything else is.
    expect((await about("/workspace/chat/gm/chat-1/thread/root-1")).shouldShowBanner).toBe(false);
    expect((await about("/workspace/chat/gm/chat-2")).shouldShowBanner).toBe(true);
});

test("going from chat to chat does not register again", async () => {
    mockPhone.permission.mockResolvedValue("granted");
    await start("/chat/chat-1");
    const before = posted(PUSH_PATH).length;
    for (const next of ["/inbox", "/chat/chat-2", "/inbox"]) {
        await act(async () => {
            router.navigate(next);
            jest.advanceTimersByTime(100);
        });
    }
    expect(posted(PUSH_PATH)).toHaveLength(before);
    mockPhone.permission.mockResolvedValue("undetermined");
});

test("a tap opens a task, and nobody is asked for anything outside a chat", async () => {
    mockTapped = tap("/workspace/tasks/project/3/task/57");
    await start("/inbox");
    expect(screen).toHavePathname("/task/57");
    expect(mockPhone.ask).not.toHaveBeenCalled();
    expect(posted(PUSH_PATH)).toEqual([]);
});

test("a tap on the reminder of a to-do opens the to-do", async () => {
    mockTapped = tap("/workspace/todo/2026-12-24/item/5");
    await start("/inbox");
    expect(screen).toHavePathname("/todo");
    expect(screen).toHaveSearchParams({ id: "5" });
});

test("an answer typed in a notification opens nothing", async () => {
    mockTapped = tap("/workspace/tasks/project/1/task/5", "genos.reply");
    await start("/");
    expect(mockTapped).toBeNull();
    expect(screen).toHavePathname("/");
});

test("the icon keeps the notification's number until the server has answered", async () => {
    // What the device kept from the last run: older than any notification since.
    answered({ chats: 1, inbox: 2, chatsAsOf: 1000, inboxAsOf: 1000 });
    await start("/inbox");
    expect(mockPhone.setBadge).not.toHaveBeenCalled();
    // One list is not the number.
    await act(async () => answered({ chats: 4, chatsAsOf: Date.now() }));
    expect(mockPhone.setBadge).not.toHaveBeenCalled();
    await act(async () => answered({ inbox: 96, inboxAsOf: Date.now() }));
    expect(mockPhone.setBadge).toHaveBeenLastCalledWith(100);
    // Read here: the icon follows at once.
    await act(async () => answered({ inbox: 95 }));
    expect(mockPhone.setBadge).toHaveBeenLastCalledWith(99);
});

test("back in front, the old copy is not written over the notification's number", async () => {
    const listeners: ((state: string) => void)[] = [];
    const listen = jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
        listeners.push(listener as (state: string) => void);
        return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    const to = (state: string) => act(async () => listeners.forEach((tell) => tell(state)));
    await start("/inbox");
    await act(async () =>
        answered({ chats: 1, inbox: 2, chatsAsOf: Date.now(), inboxAsOf: Date.now() })
    );
    expect(mockPhone.setBadge).toHaveBeenLastCalledWith(3);

    await to("background");
    mockPhone.setBadge.mockClear();
    await act(async () => void jest.advanceTimersByTime(60_000));
    await to("active");
    expect(mockPhone.setBadge).not.toHaveBeenCalled();
    // The same number as before still replaces what a notification left there.
    await act(async () => answered({ chatsAsOf: Date.now(), inboxAsOf: Date.now() }));
    expect(mockPhone.setBadge).toHaveBeenLastCalledWith(3);
    // React Native's own is played already, and a restore would leave it answering nothing.
    listen.mockImplementation(() => ({ remove: () => {} }) as never);
});

test("a notification that arrives while the app is open leaves the number to the app", async () => {
    await start("/inbox");
    expect((await about("/workspace/chat/gm/chat-2")).shouldSetBadge).toBe(false);
});

test("signing out forgets the phone", async () => {
    await start("/inbox");
    await act(async () => {
        await session.signOut();
    });
    expect(mockPhone.forget).toHaveBeenCalled();
});
