/** Notifications in the running app, with the app's own routes and a phone that is played. */
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { renderRouter, screen } from "expo-router/testing-library";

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
    removeDatabase: async () => {},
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
jest.mock("@/platform/push", () => ({ pushBuilt: true, phone: mockPhone }));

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

let mockHandler: any = null;
let mockTapped: any = null;
jest.mock("expo-notifications", () => ({
    setNotificationHandler: (handler: unknown) => (mockHandler = handler),
    useLastNotificationResponse: () => mockTapped,
    clearLastNotificationResponse: () => (mockTapped = null),
}));

const tap = (url: string) => ({ notification: { request: { content: { data: { url } } } } });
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

test("signing out forgets the phone", async () => {
    await start("/inbox");
    await act(async () => {
        await session.signOut();
    });
    expect(mockPhone.forget).toHaveBeenCalled();
});
