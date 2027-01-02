/** The to-dos in the Tasks tab, with the real list and a small server. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, Linking } from "react-native";
import * as Clipboard from "expo-clipboard";

import { useUndo } from "@/components/undo";
import { choices } from "@/features/choices/choices";
import { type DataState, useDataState } from "@/features/data/data";
import { TasksScreen } from "@/features/tasks/tasks-screen";
import { STAYS_MS } from "@/features/todos/use-todos";
import { bodyOf } from "@shared/capture-server";
import { currentDay } from "@/features/pick/day";
import { currentPick } from "@/features/pick/pick";
import { dateOf } from "@/i18n/time";
import { ApiError } from "@shared/api";

import { chooseFrom } from "./helpers/menu";
import { swipe } from "./helpers/swipes";
import { FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";
import { FakeTodoServer, stopTodos, testTodos } from "./helpers/todos";

const mockPush = jest.fn();
const mockParams = jest.fn();
let mockAsked: { part?: string } = {};
const mockTake = jest.fn(async (_: object) => {});
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: bars(),
        router: { push: (path: string) => mockPush(path), navigate: jest.fn() },
        useRouter: () => ({ push: mockPush, setParams: mockParams }),
        useLocalSearchParams: () => mockAsked,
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
    choices.close();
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
        data: {
            tasks: list,
            todos: made.todos,
            store: made.store,
            capture: { take: mockTake, get: () => null, subscribe: () => () => {} },
            files: null,
            outgoing: null,
        },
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
    await act(async () => undo!.undo!());
    await waitFor(() => expect(server.rows[0]!.isCompleted).toBe(false));
    expect(server.rows[1]!.isCompleted).toBe(false);
});

test("the words of a link open it, and the rest of the row does not", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await show(full());
    await fireEvent.press(await screen.findByText("the museum"));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://museum.example"));
});

test("many from earlier days: the first few, the others with one tap, and back", async () => {
    const server = new FakeTodoServer();
    for (let at = 1; at <= 11; at += 1) server.add(`Old ${at}`, { localDate: day(-at) });
    await show(server);
    await screen.findByText("Nothing for today");
    expect(screen.queryByText("Old 6")).toBeNull();
    await fireEvent.press(await screen.findByText("Show all (11)"));
    expect(screen.queryByText("Show all (11)")).toBeNull();
    expect(screen.getByText("Old 6")).toBeOnTheScreen();
    expect(headers()).toEqual(["Today", "From earlier days, 11"]);
    await fireEvent.press(screen.getByText("Show less"));
    expect(screen.queryByText("Old 6")).toBeNull();
});

test("the tag filter shows what it does, and one tap takes it back", async () => {
    await show(full());
    await screen.findByText("Print tickets");
    await chooseFrom("Filter", "Sales");
    expect(screen.queryByText("Print tickets")).toBeNull();
    expect(screen.getByLabelText("Call the museum. Tag Sales")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Sales. Show all to-dos again" }));
    expect(screen.getByText("Print tickets")).toBeOnTheScreen();
});

test("nothing to do is not the same as nothing loaded", async () => {
    await show(new FakeTodoServer());
    expect(await screen.findByText("All caught up")).toBeOnTheScreen();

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

test("the repeating ones are at the end of the list, and without tags there is no filter", async () => {
    await show(new FakeTodoServer());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Filter" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Repeating to-dos" }));
    expect(mockPush).toHaveBeenLastCalledWith("/todo-repeats");
});

test("the tab opens on the part that was used last", async () => {
    const tasks = new FakeTaskServer();
    tasks.tasks = [task(1, { title: "Label the keys" })];
    const { view, store } = await show(full(), tasks);
    await screen.findByText("Print tickets");
    await act(() => choices.open(store));
    await fireEvent.press(screen.getByText("My tasks"));
    expect(await screen.findByText("Label the keys")).toBeOnTheScreen();
    await view.unmount();
    // The app is ended and opened again.
    choices.close();
    await choices.open(store);
    await render(<TasksScreen />);
    expect(await screen.findByText("Label the keys")).toBeOnTheScreen();
    expect(screen.queryByText("Print tickets")).toBeNull();
});

/** The same as in the menu of a held row, which only the system can open. */
const choose = (name: string | RegExp, action: string) => {
    const row = screen.getByRole("button", { name });
    return fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: action } });
};
const offered = (name: string | RegExp) =>
    screen
        .getByRole("button", { name })
        .props.accessibilityActions.map(({ label }: { label: string }) => label);

describe("what a row offers", () => {
    test("each kind has its own, and only what works", async () => {
        const server = full();
        server.add("Water the plants", {
            isCompleted: true,
            tsCompletedAt: new Date().toISOString(),
        });
        await show(server);
        await screen.findByText("Print tickets");
        await fireEvent.press(fold(/^Completed today/));
        const all = ["Move to a day…", "Remind me…", "Tag", "Create task", "Copy link", "Delete"];
        expect(offered("Print tickets")).toEqual(["Done", "Move to tomorrow", ...all]);
        expect(offered(/^Order ink/)).toEqual(["Done", "Move to today", ...all]);
        expect(offered(/^Buy paper/)).toEqual(["Done", "Copy link", "Delete"]);
        expect(offered(/^Water the plants/)).toEqual(["Reopen", "Copy link", "Delete"]);
    });

    test("a long swipe to the left moves it to tomorrow, and Undo brings it back", async () => {
        let undo: ReturnType<typeof useUndo> = null;
        const Bar = () => {
            undo = useUndo();
            return null;
        };
        const server = full();
        await show(server, undefined, <Bar />);
        await screen.findByText("Print tickets");
        await swipe(0, -20, -700);
        await waitFor(() => expect(server.rows[0]!.localDate).toBe(day(1)));
        // Its part goes with it.
        expect(server.rows[1]!.localDate).toBe(day(1));
        expect(undo).toMatchObject({ text: "Moved: Tomorrow" });
        await act(async () => undo!.undo!());
        await waitFor(() => expect(server.rows[0]!.localDate).toBe(day(0)));
    });

    test("one from an earlier day goes to today, or to a day that is chosen", async () => {
        const server = full();
        await show(server);
        await screen.findByText("Order ink");
        await choose(/^Order ink/, "today");
        await waitFor(() => expect(server.rows[3]!.localDate).toBe(day(0)));
        await choose(/^Order ink/, "another");
        expect(mockPush).toHaveBeenLastCalledWith("/day");
        expect(currentDay()).toMatchObject({ day: day(0), ahead: true });
        await act(async () => currentDay()!.onPick(day(5)));
        await waitFor(() => expect(server.rows[3]!.localDate).toBe(day(5)));
    });

    test("the tags show their names, with the one that is set", async () => {
        const server = full();
        await show(server);
        await screen.findByText("Print tickets");
        await choose("Print tickets", "tag");
        expect(currentPick()!.options.map(({ name, selected }) => [name, selected])).toEqual([
            ["Sales", false],
            ["No tag", true],
            ["New tag", false],
            ["Edit tags", false],
        ]);
        await act(async () => currentPick()!.onPick("edit"));
        expect(mockPush).toHaveBeenLastCalledWith("/todo-tags");
        // A new one is made on its own sheet, and put on this to-do.
        await act(async () => currentPick()!.onPick("new"));
        expect(mockPush).toHaveBeenLastCalledWith(expect.stringContaining("/todo-tag?forTodo="));
        await act(async () => currentPick()!.onPick("3"));
        await waitFor(() => expect(server.rows[0]!.categoryId).toBe(3));
        await choose(/^Print tickets/, "tag");
        await act(async () => currentPick()!.onPick("none"));
        await waitFor(() => expect(server.rows[0]!.categoryId).toBeNull());
    });

    test("a task gets its words, its notes and its links; the to-do stays", async () => {
        const server = full();
        server.rows[2]!.notes = [{ type: "paragraph", content: [{ type: "text", text: "At 9" }] }];
        await show(server);
        await screen.findByText("the museum");
        await choose(/^Call the museum/, "task");
        expect(mockTake).toHaveBeenCalledWith({
            kind: "task",
            text: "Call the museum\nAt 9\nhttps://museum.example",
            project: null,
            source: null,
        });
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/capture"));
        expect(server.writes()).toEqual([]);
    });

    test("the link is the web app's, and a tap opens the to-do", async () => {
        const server = full();
        await show(server);
        await screen.findByText("Print tickets");
        await choose("Print tickets", "copy");
        const id = server.rows[0]!.itemId;
        expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
            `https://genosai.dev/workspace/todo/${day(0)}/item/${id}`
        );
        await choose("Print tickets", "remind");
        expect(mockPush).toHaveBeenLastCalledWith(`/remind?todoId=${id}`);
        await fireEvent.press(screen.getByRole("button", { name: "Print tickets" }));
        expect(mockPush).toHaveBeenLastCalledWith(`/todo?id=${id}`);
    });

    test("one that was made from a message says so, and opens the message", async () => {
        const server = full();
        const href = "https://genosai.dev/workspace/chat/gm/c1/message/9";
        server.rows[0]!.notes = bodyOf({ text: "Print", source: { href, from: "From GM" } });
        await show(server);
        // The web's short word is said in full.
        const name = "Print tickets. From a group chat";
        expect(await screen.findByRole("button", { name })).toBeOnTheScreen();
        await fireEvent.press(screen.getByText("From a group chat"));
        expect(mockPush).toHaveBeenLastCalledWith("/chat/c1?messageId=9");
        expect(offered(name)).toContain("Open message");
        await choose(name, "source");
        expect(mockPush).toHaveBeenCalledTimes(2);
        // A task that is made from it leads back to the message too.
        await choose(name, "task");
        expect(mockTake).toHaveBeenLastCalledWith({
            kind: "task",
            text: "Print tickets",
            project: null,
            source: { href, from: "From GM" },
        });
    });

    test("a deleted one leaves at once and comes back with Undo", async () => {
        let undo: ReturnType<typeof useUndo> = null;
        const Bar = () => {
            undo = useUndo();
            return null;
        };
        const server = full();
        const { todos } = await show(server, undefined, <Bar />);
        await screen.findByText("Print tickets");
        await choose("Print tickets", "delete");
        await waitFor(() => expect(screen.queryByText("Print tickets")).toBeNull());
        // With its part.
        expect(screen.queryByText("Buy paper")).toBeNull();
        await waitFor(() => expect(undo).toMatchObject({ text: "To-do deleted" }));
        await act(async () => undo!.undo!());
        expect(await screen.findByText("Buy paper")).toBeOnTheScreen();
        await act(() => todos.flush());
        expect(server.rows).toHaveLength(5);
    });
});

test("one that comes again is under Upcoming with its next day", async () => {
    const server = new FakeTodoServer();
    server.schedules = [
        {
            scheduleId: 1,
            title: "Count the cash box",
            categoryId: null,
            rrule: "RRULE:FREQ=DAILY",
            startDate: day(1),
            isActive: true,
            lastMaterializedDate: null,
        },
    ];
    await show(server);
    await fireEvent.press(await screen.findByRole("button", { name: /^Upcoming, 1/ }));
    expect(screen.getByLabelText("Count the cash box. Repeats. Next: Tomorrow")).toBeOnTheScreen();
    expect(screen.getByText("Nothing for today")).toBeOnTheScreen();
});

test("a link to the to-dos shows them, also when another part was used last", async () => {
    mockAsked = { part: "todo" };
    choices.set({ part: "projects" });
    await show(full(), undefined);
    expect(await screen.findByText("Print tickets")).toBeOnTheScreen();
    // The next tap on the parts wins over it.
    expect(mockParams).toHaveBeenCalledWith({ part: undefined });
    mockAsked = {};
});

test("the tag and the open sections that were chosen are there again", async () => {
    choices.set({ todoTag: 3, todoOpen: { coming: true, done: false, earlier: false } });
    await show(full());
    expect(await screen.findByLabelText("Call the museum. Tag Sales")).toBeOnTheScreen();
    expect(screen.queryByText("Print tickets")).toBeNull();
});

test("a kept tag that is gone shows everything, without a word", async () => {
    choices.set({ todoTag: 99 });
    await show(full());
    expect(await screen.findByText("Print tickets")).toBeOnTheScreen();
});
