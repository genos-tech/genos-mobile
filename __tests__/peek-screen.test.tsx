import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { openPeek } from "@/features/peek/peek";
import { PeekContent } from "@/features/peek/peek-content";
import { PeekScreen } from "@/features/peek/peek-screen";

import { stopTasks, task, testTasks, FakeTaskServer } from "./helpers/tasks";

const mockOptions = jest.fn((_options: unknown) => null);
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const Stack = {
        Screen: (props: { options: unknown }) => mockOptions(props.options),
        Toolbar: Object.assign(() => null, { Button: () => null }),
    };
    return {
        Stack,
        useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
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

test("the sheet is as high as what is in it, and a long one can be pulled up", async () => {
    const server = new FakeTaskServer();
    server.tasks.push(task(1, { title: "Order the posters" }));
    const { tasks } = await testTasks(server);
    const state = { status: "ready", data: { tasks } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    openPeek({ push: jest.fn() } as never, { peek: { kind: "task", id: "1" }, open: () => {} });
    await render(<PeekScreen />);
    await screen.findByText("Order the posters");
    const detents = () =>
        (mockOptions.mock.lastCall![0] as { sheetAllowedDetents: number[] }).sheetAllowedDetents;
    expect(detents()).toEqual([0.5, 1]);
    const measured = (height: number) => ({ nativeEvent: { layout: { height } } });
    await fireEvent(screen.getByTestId("looked-into-head"), "layout", measured(50));
    await fireEvent(screen.getByTestId("looked-into"), "layout", measured(100));
    expect(detents()).toHaveLength(1);
    expect(detents()[0]).toBeLessThan(0.3);
    await fireEvent(screen.getByTestId("looked-into"), "layout", measured(2000));
    expect(detents()).toEqual([0.5, 1]);
});
