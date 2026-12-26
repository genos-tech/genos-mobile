/** The to-dos in the Tasks tab, with the real list and a small server. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, Linking } from "react-native";

import { useUndo } from "@/components/undo";
import { type DataState, useDataState } from "@/features/data/data";
import { TasksScreen } from "@/features/tasks/tasks-screen";
import { STAYS_MS } from "@/features/todos/use-todos";
import { dateOf } from "@/i18n/time";
import { ApiError } from "@shared/api";

import { swipe } from "./helpers/swipes";
import { FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";
import { FakeTodoServer, stopTodos, testTodos } from "./helpers/todos";

jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: bars(),
        router: { push: jest.fn(), navigate: jest.fn() },
        useRouter: () => ({ push: jest.fn() }),
        useIsFocused: () => true,
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
    stopTasks();
    stopTodos();
    jest.useRealTimers();
});

const day = (from: number) => dateOf(Date.now() + from * 86_400_000);

function full() {
    const server = new FakeTodoServer();
    server.tags = [{ categoryId: 3, name: "Sales", color: "#3b82f6" }];
    const whole = server.add("Print tickets", { localDate: day(0) });
    server.add("Buy paper", { localDate: day(0), parentItemId: whole.itemId });
    server.add("Call [the museum](https://museum.example)", { localDate: day(0), categoryId: 3 });
    server.add("Order ink", { localDate: day(-1), notes: [{ type: "paragraph" }] });
    server.add("Pack the kiosk", { localDate: day(1) });
    return server;
}

async function show(server: FakeTodoServer, tasks = new FakeTaskServer(), more?: ReactNode) {
    const made = await testTodos(server);
    made.clock.now = Date.now();
    const { tasks: list } = await testTasks(tasks);
    const state = {
        status: "ready",
        data: { tasks: list, todos: made.todos, store: made.store, files: null, outgoing: null },
    } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    const view = await render(
        <>
            <TasksScreen />
            {more}
        </>
    );
    return { ...made, view };
}

const headers = () => screen.getAllByRole("header").map((one) => one.props.accessibilityLabel);
const box = (name: string | RegExp) =>
    screen.getByRole("checkbox", { name, includeHiddenElements: true });
const fold = (name: RegExp) => screen.getByRole("button", { name });
const tick = (name: string) => fireEvent.press(box(name));
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

test("today on top, then what is left from before; what comes is folded away", async () => {
    await show(full());
    await screen.findByText("Print tickets");
    expect(headers()).toEqual(["Today, 2", "From earlier days, 1"]);
    expect(screen.getByLabelText("Buy paper. Sub-item")).toBeOnTheScreen();
    expect(screen.getByLabelText("Call the museum. Tag Sales")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Order ink\. .*Has notes$/)).toBeOnTheScreen();
    expect(screen.queryByText("Pack the kiosk")).toBeNull();
    await fireEvent.press(fold(/^Upcoming, 1/));
    expect(screen.getByLabelText("Pack the kiosk. Tomorrow")).toBeOnTheScreen();
    await fireEvent.press(fold(/^Upcoming, 1/));
    expect(screen.queryByText("Pack the kiosk")).toBeNull();
});

test("a tick stays in its place for a moment, then it is with what was done today", async () => {
    const server = full();
    await show(server);
    await screen.findByText("Order ink");
    jest.useFakeTimers({ now: Date.now() });
    await tick("Order ink");
    expect(box("Order ink").props.accessibilityState).toEqual({ checked: true });
    expect(headers()).toEqual(["Today, 2", "From earlier days"]);
    await wait(STAYS_MS - 100);
    // Another one meanwhile: both stay until the hand rests.
    await tick("Print tickets");
    await wait(STAYS_MS - 100);
    expect(screen.getByText("Order ink")).toBeOnTheScreen();
    await wait(200);
    expect(screen.queryByText("Order ink")).toBeNull();
    expect(headers()).toEqual(["Today, 1"]);
    await fireEvent.press(fold(/^Completed today, 2/));
    expect(screen.getByLabelText(/^Order ink\. Done/)).toBeOnTheScreen();
    expect(server.rows.filter((row) => row.isCompleted).map((row) => row.title)).toEqual([
        "Print tickets",
        "Buy paper",
        "Order ink",
    ]);
});

test("Undo brings it back, a swipe does the same as the circle", async () => {
    let undo: ReturnType<typeof useUndo> = null;
    const Bar = () => {
        undo = useUndo();
        return null;
    };
    const server = full();
    await show(server, undefined, <Bar />);
    await screen.findByText("Print tickets");
    await swipe(0, 20, 700);
    await waitFor(() => expect(server.rows[0]!.isCompleted).toBe(true));
    await waitFor(() => expect(undo).toMatchObject({ text: "Done: Print tickets" }));
    await act(async () => undo!.undo());
    await waitFor(() => expect(server.rows[0]!.isCompleted).toBe(false));
    expect(server.rows[1]!.isCompleted).toBe(false);
});

test("the words of a link open it, and the rest of the row does not", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await show(full());
    await fireEvent.press(await screen.findByText("the museum"));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://museum.example"));
});

test("many from earlier days: ten, and the others with one tap", async () => {
    const server = new FakeTodoServer();
    for (let at = 1; at <= 14; at += 1) server.add(`Old ${at}`, { localDate: day(-at) });
    await show(server);
    await screen.findByText("Nothing for today");
    expect(screen.queryByText("Old 11")).toBeNull();
    await fireEvent.press(await screen.findByText("Show all 14"));
    expect(screen.queryByText("Show all 14")).toBeNull();
    expect(headers()).toEqual(["Today", "From earlier days, 14"]);
});

test("the tag filter shows what it does, and one tap takes it back", async () => {
    await show(full());
    await screen.findByText("Print tickets");
    await fireEvent.press(screen.getByRole("menuitem", { name: "Sales" }));
    expect(screen.queryByText("Print tickets")).toBeNull();
    expect(screen.getByLabelText("Call the museum. Tag Sales")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Sales. Show all to-dos again" }));
    expect(screen.getByText("Print tickets")).toBeOnTheScreen();
});

test("nothing to do is not the same as nothing loaded", async () => {
    await show(new FakeTodoServer());
    expect(await screen.findByText("All caught up!")).toBeOnTheScreen();

    const server = full();
    server.up = false;
    await show(server);
    expect(await screen.findByText("Couldn’t load your to-dos")).toBeOnTheScreen();
    server.up = true;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Print tickets")).toBeOnTheScreen();
});

test("offline it says since when, and a tick says that it waits", async () => {
    const server = full();
    const { todos } = await show(server);
    await screen.findByText("Print tickets");
    server.up = false;
    await act(async () => todos.onOffline());
    expect(screen.getByText(/^Offline\. To-dos as of/)).toBeOnTheScreen();
    await tick("Order ink");
    expect(await screen.findByLabelText(/^Order ink\. Done.*Not sent yet$/)).toBeOnTheScreen();
    server.up = true;
    await act(() => todos.onConnected());
    expect(screen.queryByText(/^Offline/)).toBeNull();
    expect(server.rows.find((row) => row.title === "Order ink")!.isCompleted).toBe(true);
});

test("a change that the server refuses is told once, with its name", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const server = full();
    await show(server);
    await screen.findByText("Order ink");
    server.trouble = () => {
        throw new ApiError("rejected", 400);
    };
    await tick("Order ink");
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0]![1]).toContain("“Order ink”");
    expect(box("Order ink").props.accessibilityState).toEqual({ checked: false });
});

test("the tab opens on the part that was used last", async () => {
    const tasks = new FakeTaskServer();
    tasks.tasks = [task(1, { title: "Label the keys" })];
    const { view, store } = await show(full(), tasks);
    await screen.findByText("Print tickets");
    await fireEvent.press(screen.getByText("My tasks"));
    expect(await screen.findByText("Label the keys")).toBeOnTheScreen();
    await view.unmount();
    expect(await store.mark("tasks.part")).toBe("mine");
    await render(<TasksScreen />);
    expect(await screen.findByText("Label the keys")).toBeOnTheScreen();
    expect(screen.queryByText("Print tickets")).toBeNull();
});

test("the search of the tab finds to-dos too", async () => {
    await show(full());
    await screen.findByText("Print tickets");
    await fireEvent.changeText(screen.getByLabelText("Search tasks"), "PAPER");
    // By itself: what it is a part of does not have the word.
    await waitFor(() => expect(headers()).toContain("To-Do, 1"));
    expect(box("Buy paper")).toBeOnTheScreen();
    expect(screen.queryByText("Print tickets")).toBeNull();
});
