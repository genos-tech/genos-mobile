/** Tags and repeating to-dos (MIP-4002): the four sheets, with the real store and calls. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, StyleSheet, type TextStyle, type ViewStyle } from "react-native";

import { choices } from "@/features/choices/choices";
import { type DataState, useDataState } from "@/features/data/data";
import { RepeatScreen } from "@/features/todos/repeat-screen";
import { RepeatsScreen } from "@/features/todos/repeats-screen";
import { TagScreen } from "@/features/todos/tag-screen";
import { TagsScreen } from "@/features/todos/tags-screen";
import { dateOf } from "@/i18n/time";

import { picks } from "./helpers/picks";
import { FakeTodoServer, stopTodos, testTodos } from "./helpers/todos";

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
            onPress: props.disabled ? undefined : props.onPress,
        });
    return {
        useRouter: () => ({ push: mockPush, back: mockBack }),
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
afterEach(() => {
    stopTodos();
    choices.close();
});

async function show(element: React.ReactElement, server: FakeTodoServer) {
    const made = await testTodos(server);
    made.clock.now = Date.now();
    await made.todos.onConnected();
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { todos: made.todos },
    } as unknown as DataState);
    const view = await render(element);
    return { ...made, view };
}
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
const withTags = () => {
    const server = new FakeTodoServer();
    server.tags = [{ categoryId: 3, name: "Sales", color: "#ff2323" }];
    return server;
};
const withRepeat = (over = {}) => {
    const server = withTags();
    server.schedules = [
        {
            scheduleId: 7,
            categoryId: 3,
            title: "Check the till",
            rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=8",
            startDate: "2026-01-05",
            isActive: true,
            lastMaterializedDate: dateOf(Date.now()),
            ...over,
        },
    ];
    return server;
};

test("a tag is added with the color chosen, and a name that is there is refused", async () => {
    const server = withTags();
    const { todos } = await show(<TagScreen id={null} forTodo={null} />, server);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Sales");
    await press("Add");
    expect(screen.getByText("You already have a tag with that name.")).toBeOnTheScreen();
    expect(server.writes()).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText("Name"), " Office ");
    await fireEvent.press(screen.getByRole("radio", { name: "Teal" }));
    await press("Add");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(todos.get().tags).toMatchObject([
        { name: "Sales" },
        { name: "Office", color: "#008080" },
    ]);
});

test("a new tag asked for by a to-do is put on it", async () => {
    const server = withTags();
    server.add("Print tickets", { localDate: dateOf(Date.now()) });
    const made = await testTodos(server);
    made.clock.now = Date.now();
    await made.todos.onConnected();
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { todos: made.todos },
    } as unknown as DataState);
    await render(<TagScreen id={null} forTodo={made.todos.get().todos[0]!.id} />);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Office");
    await press("Add");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    await waitFor(() => expect(server.rows[0]!.categoryId).not.toBeNull());
});

test("a tag is renamed and deleted only after the question", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const server = withTags();
    await show(<TagScreen id={3} forTodo={null} />, server);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Shop");
    await press("Save");
    await waitFor(() => expect(server.tags).toMatchObject([{ name: "Shop" }]));
    await press("Delete tag");
    expect(alert.mock.calls[0]![0]).toBe("Delete “Shop”?");
    expect(server.tags).toHaveLength(1);
    await act(async () => alert.mock.calls[0]![2]![1]!.onPress!());
    await waitFor(() => expect(server.tags).toEqual([]));
    alert.mockRestore();
});

test("without a connection it says so and keeps what was typed", async () => {
    const server = withTags();
    await show(<TagScreen id={null} forTodo={null} />, server);
    server.up = false;
    await fireEvent.changeText(screen.getByLabelText("Name"), "Office");
    await press("Add");
    await waitFor(() =>
        expect(screen.getByText("You’re offline. Nothing was changed")).toBeOnTheScreen()
    );
    expect(screen.getByLabelText("Name").props.value).toBe("Office");
    expect(mockBack).not.toHaveBeenCalled();
});

test("the list of tags opens one, and offers the first one when there is none", async () => {
    const server = withTags();
    const { view } = await show(<TagsScreen />, server);
    await press("Sales");
    expect(mockPush).toHaveBeenCalledWith("/todo-tag?id=3");
    await view.unmount();
    stopTodos();
    await show(<TagsScreen />, new FakeTodoServer());
    expect(screen.getByText("No tags yet")).toBeOnTheScreen();
});

test("the list of repeating ones says how often, and which are paused", async () => {
    await show(<RepeatsScreen />, withRepeat({ isActive: false }));
    await press(/Check the till. Weekly on Mon · Paused. Sales/);
    expect(mockPush).toHaveBeenCalledWith("/todo-repeat?id=7");
});

test("a new repeating one is daily, and its first to-do is today's", async () => {
    const server = withTags();
    await show(<RepeatScreen id={null} />, server);
    expect(screen.getByText("First: today")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("To-do"), "Water the plants");
    await press("Add");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(server.schedules).toMatchObject([
        {
            title: "Water the plants",
            rrule: "RRULE:FREQ=DAILY",
            startDate: dateOf(Date.now()),
            categoryId: null,
            isActive: true,
        },
    ]);
    await waitFor(() => expect(server.titles()).toEqual(["Water the plants"]));
});

test("a change sends only what was changed, and keeps how it ends", async () => {
    const server = withRepeat();
    await show(<RepeatScreen id={7} />, server);
    await press("Every, One more");
    await fireEvent.press(screen.getByRole("checkbox", { name: "Wednesday" }));
    await press("Save");
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [sent] = server.writes();
    expect(sent!.body).toEqual({ rrule: "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=8" });
});

test("it is paused and deleted here, the made to-dos stay", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const server = withRepeat();
    await show(<RepeatScreen id={7} />, server);
    await fireEvent(screen.getByRole("switch", { name: "Paused" }), "valueChange", true);
    await press("Save");
    await waitFor(() => expect(server.schedules[0]).toMatchObject({ isActive: false }));
    await press("Delete repeating to-do");
    await act(async () => alert.mock.calls[0]![2]![1]!.onPress!());
    await waitFor(() => expect(server.schedules).toEqual([]));
    alert.mockRestore();
});

test("with no list yet it says it did not come, and can be asked again", async () => {
    const server = withTags();
    server.up = false;
    await show(<TagsScreen />, server);
    expect(screen.queryByText("No tags yet")).toBeNull();
    server.up = true;
    await press("Try again");
    await waitFor(() => expect(screen.getByText("Sales")).toBeOnTheScreen());
});

/** The ground and the words of a tag, as they are drawn. */
const look = (name: string) => {
    const words = screen.getByText(name);
    const { color } = StyleSheet.flatten(words.props.style as TextStyle)!;
    const { backgroundColor } = StyleSheet.flatten(words.parent!.props.style as ViewStyle)!;
    return [backgroundColor, color];
};

test("a tag has its own color wherever it is shown, with words that can be read on it", async () => {
    const server = withRepeat();
    server.tags = [
        { categoryId: 3, name: "Sales", color: "#ffd400" },
        { categoryId: 4, name: "Plain", color: null },
    ];
    const { view } = await show(<TagsScreen />, server);
    expect(look("Sales")).toEqual(["#ffd400", "black"]);
    // Grey without one of its own, as on the web.
    // White on this grey is under 4.5 to 1.
    expect(look("Plain")).toEqual(["#808080", "black"]);
    await view.unmount();
    const list = await show(<RepeatsScreen />, server);
    expect(look("Sales")).toEqual(["#ffd400", "black"]);
    await list.view.unmount();

    await show(<RepeatScreen id={7} />, server);
    expect(look("Sales")).toEqual(["#ffd400", "black"]);
    const asked = picks(mockPush, "Plain");
    await press("Tag, Sales");
    expect(asked).toMatchObject([
        { title: "Tag", names: ["Sales", "Plain", "No tag"], ticked: ["Sales"] },
    ]);
    // White on this grey is under 4.5 to 1.
    expect(look("Plain")).toEqual(["#808080", "black"]);
    await press("Save");
    await waitFor(() => expect(server.schedules[0]).toMatchObject({ categoryId: 4 }));
});
