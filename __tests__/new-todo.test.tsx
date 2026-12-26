/** A to-do at once, from the "+" of the Tasks tab (MIP-4031), with the real store. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, AppState } from "react-native";

import { choices } from "@/features/choices/choices";
import { type DataState, useDataState } from "@/features/data/data";
import { currentDay } from "@/features/pick/day";
import { NewTodoScreen } from "@/features/todos/new-todo-screen";
import { dateOf } from "@/i18n/time";

import { FakeTodoServer, stopTodos, testTodos } from "./helpers/todos";

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        useRouter: () => ({ push: mockPush, back: mockBack }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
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

const day = (from: number) => dateOf(Date.now() + from * 86_400_000);

async function show(server = new FakeTodoServer()) {
    const made = await testTodos(server);
    made.clock.now = Date.now();
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { todos: made.todos },
    } as unknown as DataState);
    const view = await render(<NewTodoScreen />);
    const written = () => made.todos.get().todos.map(({ title, day: on }) => [title, on]);
    return { ...made, server, view, written };
}
const field = () => screen.getByLabelText("New to-do");
const type = (words: string) => fireEvent.changeText(field(), words);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
const submit = () => fireEvent(field(), "submitEditing");

test("return adds it to today and the field is empty for the next one", async () => {
    const { written } = await show();
    await type("Call the print shop");
    await submit();
    await waitFor(() => expect(written()).toEqual([["Call the print shop", day(0)]]));
    expect(field().props.value).toBe("");
    expect(screen.getByText("Saved to To-Do for today")).toBeOnTheScreen();
    await type("Book the room");
    await submit();
    await waitFor(() => expect(written()).toHaveLength(2));
});

test("without a connection it is on the list at once, and sent later", async () => {
    const server = new FakeTodoServer();
    server.up = false;
    const { written } = await show(server);
    await type("Offline one");
    await submit();
    await waitFor(() => expect(written()).toEqual([["Offline one", day(0)]]));
});

test("tomorrow is one tap, another day two", async () => {
    const { written } = await show();
    await press("Tomorrow");
    await type("Water the plants");
    await submit();
    await waitFor(() => expect(written()).toEqual([["Water the plants", day(1)]]));
    expect(screen.getByText("Saved to To-Do for tomorrow")).toBeOnTheScreen();
    await press("Another day");
    expect(mockPush).toHaveBeenCalledWith("/day");
    await act(async () => currentDay()!.onPick(day(10)));
    await type("Later");
    await submit();
    await waitFor(() => expect(written()).toContainEqual(["Later", day(10)]));
});

test("what is in the field when it is closed is added: nothing typed is lost", async () => {
    const { written, view } = await show();
    await press("Done");
    expect(mockBack).toHaveBeenCalled();
    await type("Half written");
    await view.unmount();
    await waitFor(() => expect(written()).toEqual([["Half written", day(0)]]));
});

test("an empty field adds nothing", async () => {
    const { written, view } = await show();
    await type("   ");
    await submit();
    await view.unmount();
    expect(written()).toEqual([]);
});

test("with one tag shown on the list it gets that tag, until the tag is taken off", async () => {
    const server = new FakeTodoServer();
    server.tags = [{ categoryId: 5, name: "Shop", color: null }];
    const made = await testTodos(server);
    await made.todos.refresh();
    const tag = made.todos.get().tags[0]!;
    choices.set({ todoTag: tag.id });
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { todos: made.todos },
    } as unknown as DataState);
    await render(<NewTodoScreen />);
    const tags = () => made.todos.get().todos.map(({ title, tagId }) => [title, tagId]);
    await type("Tagged");
    await submit();
    await waitFor(() => expect(tags()).toContainEqual(["Tagged", tag.id]));
    await press(tag.name);
    await type("Untagged");
    await submit();
    await waitFor(() => expect(tags()).toContainEqual(["Untagged", null]));
    await press(tag.name);
    await type("Tagged again");
    await submit();
    await waitFor(() => expect(tags()).toContainEqual(["Tagged again", tag.id]));
});

test("what is typed is added when the app is left", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    const { written } = await show();
    await type("Before the call");
    await act(async () => listen.mock.calls.forEach(([, listener]) => listener("background")));
    await waitFor(() => expect(written()).toEqual([["Before the call", day(0)]]));
});

test("a failure with no field left to hold the words says them", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { todos, view } = await show();
    jest.spyOn(todos, "add").mockRejectedValue(new Error("full"));
    await type("On the way out");
    await view.unmount();
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Not saved: On the way out"));
});

test("a to-do the device could not keep stays in the field", async () => {
    const { todos } = await show();
    jest.spyOn(todos, "add").mockRejectedValueOnce(new Error("full"));
    await type("Kept");
    await submit();
    await waitFor(() => expect(screen.getByText(/could not keep it/)).toBeOnTheScreen());
    expect(field().props.value).toBe("Kept");
});
