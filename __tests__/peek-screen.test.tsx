import { act, render, screen } from "@testing-library/react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { openPeek } from "@/features/peek/peek";
import { PeekContent } from "@/features/peek/peek-content";

import { stopTasks, task, testTasks, FakeTaskServer } from "./helpers/tasks";

jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        useRouter: () => ({ push: jest.fn() }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        useIsFocused: () => true,
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

afterEach(stopTasks);

test("a task is looked into without its screen", async () => {
    const server = new FakeTaskServer();
    server.tasks.push(task(1, { title: "Order the posters" }));
    const { tasks } = await testTasks(server);
    const state = { status: "ready", data: { tasks } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await render(<PeekContent peek={{ kind: "task", id: "1" }} />);
    expect(await screen.findByText("Order the posters")).toBeOnTheScreen();
    expect(screen.getByText("What it is about")).toBeOnTheScreen();
    await act(async () => {});
    // Looking writes nothing.
    expect(server.written).toEqual([]);
});

test("a task that cannot be read says which thing failed", async () => {
    const server = new FakeTaskServer();
    server.up = false;
    const { tasks } = await testTasks(server);
    const state = { status: "ready", data: { tasks } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await render(<PeekContent peek={{ kind: "task", id: "1" }} />);
    expect(await screen.findByText("Couldn’t load the tasks")).toBeOnTheScreen();
});

test("the sheet is asked for with what a tap on the row does", () => {
    const router = { push: jest.fn() };
    openPeek(router as never, { peek: { kind: "task", id: "1" }, open: () => {} });
    expect(router.push).toHaveBeenCalledWith("/peek");
});

const said = (seq: number, text: string) => ({
    id: `m${seq}`,
    seq,
    channelId: "c1",
    tsSent: `2026-12-25T10:0${seq}:00Z`,
    sender: { userId: "ben", userName: "Ben" },
    body: [{ type: "paragraph", content: text }],
});

test("a chat is looked into from its first unread message, and nothing is marked read", async () => {
    const chat = { id: "c1", kind: 2, title: "Kiosk launch", unreadCount: 2, lastReadSeq: 1 };
    const chats = { chats: [chat] };
    const read = jest.fn();
    const room = {
        messages: [said(3, "third"), said(2, "second"), said(1, "first")],
        unsent: [],
        status: "ready",
        older: "end",
        newer: "end",
        target: null,
        newFrom: null,
        threads: {},
        failedIn: [],
    };
    const state = {
        status: "ready",
        data: {
            chats: { get: () => chats, subscribe: () => () => {}, read },
            rooms: new Set(),
            room: () => ({
                get: () => room,
                subscribe: () => () => {},
                open: async () => {},
                close: () => {},
            }),
        },
    } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await render(<PeekContent peek={{ kind: "chat", id: "c1" }} />);
    expect(screen.getByText("Kiosk launch")).toBeOnTheScreen();
    expect(screen.getByText("second")).toBeOnTheScreen();
    expect(screen.getByText("third")).toBeOnTheScreen();
    // What was read before is not where it starts.
    expect(screen.queryByText("first")).toBeNull();
    expect(read).not.toHaveBeenCalled();
});
