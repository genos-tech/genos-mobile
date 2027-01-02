/** The sheet of a task's repeat (MIP-4108), with the real store and calls. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { TaskRepeatScreen } from "@/features/tasks/repeat-screen";
import { ApiError } from "@shared/api";

import { chooseFrom } from "./helpers/menu";
import { FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => {
    const { createElement, useEffect } = jest.requireActual("react");
    const { Pressable } = jest.requireActual("react-native");
    /** The bar's button, named by its words or by what a screen reader says for its symbol. */
    const Button = (props: {
        accessibilityLabel?: string;
        children?: string;
        disabled?: boolean;
        onPress?: () => void;
    }) =>
        createElement(Pressable, {
            accessibilityRole: "button",
            accessibilityLabel: props.accessibilityLabel ?? props.children,
            accessibilityState: { disabled: !!props.disabled },
            onPress: props.disabled ? undefined : props.onPress,
        });
    return {
        useRouter: () => ({ push: mockPush, back: mockBack }),
        useIsFocused: () => true,
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Stack: {
            Screen: () => null,
            Toolbar: Object.assign(({ children }: { children: unknown }) => children, { Button }),
        },
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);

beforeEach(() => jest.clearAllMocks());
afterEach(() => stopTasks());

const PATH = "/api/v2/task/1/repeat/";
const monthly = {
    frequency: "monthly",
    weekdays: [],
    monthDay: 25,
    daysBefore: 0,
    state: "active",
    date: "2026-12-25",
    nextDate: "2099-01-25",
    pausedReason: null,
    timeZone: "UTC",
};

function withTask(repeat: Record<string, unknown> | null = null) {
    const server = new FakeTaskServer();
    server.tasks = [task(1, { title: "Send the invoices", dueDate: "2099-01-25" })];
    server.repeats = { "1": repeat };
    return server;
}

async function show(server: FakeTaskServer) {
    const made = await testTasks(server);
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { tasks: made.tasks },
    } as unknown as DataState);
    await render(<TaskRepeatScreen id="1" />);
    await screen.findByText("How often", { includeHiddenElements: true });
    return made;
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.press(button(name));
const disabled = (name: string) => !!button(name).props.accessibilityState?.disabled;
const written = (server: FakeTaskServer) => server.written;

test("a new one starts monthly on the day of the due date, and says what follows", async () => {
    const server = withTask();
    await show(server);
    expect(await screen.findByText(/^Next: .*February 25, 2099/)).toBeOnTheScreen();
    await press("Repeat");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(written(server)).toEqual([
        { path: `put ${PATH}`, body: { frequency: "monthly", monthDay: 25, daysBefore: 0 } },
    ]);
});

test("weekly takes its days and how early the task is made", async () => {
    const server = withTask();
    await show(server);
    await act(async () => void chooseFrom("How often", "Weekly"));
    await act(async () => void chooseFrom("Make the task", "3 days before it is due"));
    await press("Repeat");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [sent] = written(server);
    expect(sent!.body).toMatchObject({ frequency: "weekly", daysBefore: 3 });
    expect(sent!.body.weekdays).toHaveLength(1);
});

test("nothing is saved until something is changed", async () => {
    const server = withTask(monthly);
    await show(server);
    expect(disabled("Save")).toBe(true);
    await act(async () => void chooseFrom("How often", "Daily"));
    expect(disabled("Save")).toBe(false);
});

test("today is the day of the repeat's time zone, not this phone's", async () => {
    // Noon in UTC on the 10th is already the 11th at +14.
    jest.useFakeTimers({ advanceTimers: true, now: Date.parse("2027-01-10T12:00:00Z") });
    const server = withTask({
        ...monthly,
        timeZone: "Pacific/Kiritimati",
        date: "2027-01-01",
        nextDate: "2027-01-02",
    });
    server.tasks = [task(1, { title: "Send the invoices", dueDate: "2027-01-01" })];
    await show(server);
    await act(async () => void chooseFrom("How often", "Daily"));
    expect(screen.getByText(/^Next: .*January 11/)).toBeOnTheScreen();
    jest.useRealTimers();
});

test("resuming with a new rule asks to resume first, so a refusal stores nothing", async () => {
    const server = withTask({ ...monthly, state: "paused", pausedReason: "too_many_open" });
    await show(server);
    await act(async () => void chooseFrom("How often", "Daily"));
    await fireEvent(screen.getByRole("switch", { name: "Pause" }), "valueChange", false);
    await press("Save");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(written(server).map(({ path }) => path)).toEqual([`patch ${PATH}`, `put ${PATH}`]);
});

test("it says why it is paused, and resuming changes no rule", async () => {
    const server = withTask({ ...monthly, state: "paused", pausedReason: "too_many_open" });
    await show(server);
    expect(screen.getByText(/^Paused: 10 of its tasks are open/)).toBeOnTheScreen();
    await fireEvent(screen.getByRole("switch", { name: "Pause" }), "valueChange", false);
    await press("Save");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(written(server)).toEqual([{ path: `patch ${PATH}`, body: { paused: false } }]);
});

test("stopping asks first, and leaves the tasks", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const server = withTask(monthly);
    await show(server);
    await press("Stop repeating");
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual(["Stop repeating?", "Its tasks stay."]);
    expect(written(server)).toEqual([]);
    await act(async () => alert.mock.calls[0]![2]![1]!.onPress!());
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(written(server).map(({ path }) => path)).toEqual([`delete ${PATH}`]);
    alert.mockRestore();
});

test("without the right to set one it can only be paused or stopped, and no plan is named", async () => {
    const server = withTask(monthly);
    server.planAllows = false;
    await show(server);
    expect(screen.getByText("Repeating tasks aren’t available to you.")).toBeOnTheScreen();
    expect(screen.queryByText(/\bplan\b/i)).toBeNull();
    expect(disabled("Save")).toBe(true);
    await fireEvent(screen.getByRole("switch", { name: "Pause" }), "valueChange", true);
    await press("Save");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(written(server)).toEqual([{ path: `patch ${PATH}`, body: { paused: true } }]);
});

test("a refusal is said in the app's words, and the sheet stays", async () => {
    const server = withTask();
    server.refuse.set(
        `write ${PATH}`,
        new ApiError("rejected", 409, false, false, false, "too_many_repeats")
    );
    await show(server);
    await press("Repeat");
    expect(await screen.findByText(/already has 20 active repeats/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
});

test("when the server does not answer, it can be asked again", async () => {
    const server = withTask();
    server.up = false;
    const made = await testTasks(server);
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { tasks: made.tasks },
    } as unknown as DataState);
    await render(<TaskRepeatScreen id="1" />);
    await screen.findByText("Try again");
    server.up = true;
    await act(async () => void fireEvent.press(screen.getByText("Try again")));
    expect(
        await screen.findByText("How often", { includeHiddenElements: true })
    ).toBeOnTheScreen();
});
