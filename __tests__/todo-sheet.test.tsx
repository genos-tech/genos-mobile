/** One to-do, opened over the list, with the real list and a small server. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { TodoRemindScreen } from "@/features/todos/todo-remind-screen";
import { TodoScreen } from "@/features/todos/todo-screen";
import { dateOf } from "@/i18n/time";
import { ApiError } from "@shared/api";
import { bodyOf } from "@shared/capture-server";

import { FakeTodoServer, stopTodos, testTodos } from "./helpers/todos";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockDismiss = jest.fn();
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@react-native-community/datetimepicker", () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        Stack: jest.requireActual("./helpers/task-bars").bars(),
        router: { push: (path: string) => mockPush(path), navigate: jest.fn() },
        useRouter: () => ({ push: mockPush, back: mockBack, dismiss: mockDismiss }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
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
    stopTodos();
    jest.useRealTimers();
});

async function show(server: FakeTodoServer, id: unknown) {
    const made = await testTodos(server);
    await made.todos.onConnected();
    const state = { status: "ready", data: { todos: made.todos } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    const view = await render(<TodoScreen id={String(id)} />);
    return { ...made, view };
}
const title = () => screen.getByLabelText("To-do");
const notes = () => screen.getByLabelText("Notes");
const adding = () => screen.getByLabelText("Add sub-item");
const type = (field: ReturnType<typeof title>, text: string) => fireEvent.changeText(field, text);

test("the words and the notes are kept without a button", async () => {
    const server = new FakeTodoServer();
    const row = server.add("Buy paper");
    await show(server, row.itemId);
    await type(title(), "Buy thick\npaper");
    await fireEvent(title(), "blur");
    await waitFor(() => expect(row.title).toBe("Buy thick paper"));
    await type(notes(), "A4\n120 g");
    // No blur: a moment after the last letter is enough.
    await waitFor(() => expect(row.notes).toHaveLength(2));
    await type(title(), "  ");
    await fireEvent(title(), "blur");
    expect(title().props.value).toBe("Buy thick paper");
    expect(row.title).toBe("Buy thick paper");
});

test("what is typed is kept when the sheet closes or the app is left", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    const server = new FakeTodoServer();
    const row = server.add("Buy paper");
    const { todos, view } = await show(server, row.itemId);
    await type(title(), "Buy ink");
    await act(async () => listen.mock.calls.forEach(([, listener]) => listener("background")));
    expect(todos.find(String(row.itemId))?.title).toBe("Buy ink");
    await type(adding(), "Black");
    await type(title(), "Buy more ink");
    await view.unmount();
    expect(todos.find(String(row.itemId))?.title).toBe("Buy more ink");
    await waitFor(() => expect(server.titles()).toEqual(["Buy more ink", "Black"]));
});

test("news from elsewhere does not change a field that someone types in", async () => {
    const server = new FakeTodoServer();
    const row = server.add("Buy paper");
    const { todos } = await show(server, row.itemId);
    await type(title(), "Buy pap");
    row.title = "From the web";
    await act(() => todos.refresh());
    expect(title().props.value).toBe("Buy pap");
});

test("parts are added one after the other, ticked and changed in place", async () => {
    const server = new FakeTodoServer();
    const row = server.add("Plan the visit");
    await show(server, row.itemId);
    for (const part of ["Book a room", "Ask Priya"]) {
        await type(adding(), part);
        await fireEvent(adding(), "submitEditing");
        expect(adding().props.value).toBe("");
    }
    await waitFor(() => expect(server.rows).toHaveLength(3));
    expect(server.rows.slice(1).map((one) => one.parentItemId)).toEqual([row.itemId, row.itemId]);
    await fireEvent.press(screen.getByRole("checkbox", { name: "Ask Priya" }));
    await waitFor(() => expect(server.rows[2]!.isCompleted).toBe(true));
    const [first] = screen.getAllByLabelText("Sub-item");
    await type(first!, "Book a big room");
    await fireEvent(first!, "blur");
    await waitFor(() => expect(server.rows[1]!.title).toBe("Book a big room"));
});

test("a part has no parts, and nothing is added to what is done", async () => {
    const server = new FakeTodoServer();
    const row = server.add("Plan the visit");
    const part = server.add("Book a room", { parentItemId: row.itemId });
    const { view } = await show(server, part.itemId);
    expect(screen.queryByLabelText("Add sub-item")).toBeNull();
    await view.unmount();
    const done = server.add("Done", { isCompleted: true });
    await show(server, done.itemId);
    expect(screen.queryByLabelText("Add sub-item")).toBeNull();
});

test("notes with a format are shown and not changed here", async () => {
    const server = new FakeTodoServer();
    const text = { type: "text", text: "Important", styles: { bold: true } };
    const row = server.add("One", { notes: [{ type: "paragraph", content: [text] }] });
    await show(server, row.itemId);
    expect(screen.getByText("Important")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Notes")).toBeNull();
    expect(screen.getByText(/Change them on the web/)).toBeOnTheScreen();
});

test("a text that the server does not take stays, and can be sent again", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    await show(server, row.itemId);
    server.trouble = () => {
        throw new ApiError("rejected", 400);
    };
    await type(title(), "Two");
    await fireEvent(title(), "blur");
    expect(await screen.findByText(/didn’t accept this text/)).toBeOnTheScreen();
    expect(title().props.value).toBe("Two");
    server.trouble = null;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(row.title).toBe("Two"));
    await waitFor(() => expect(screen.queryByText(/didn’t accept this text/)).toBeNull());
});

test("one that is deleted elsewhere says so; words typed before that become a new one", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    const { todos } = await show(server, row.itemId);
    await type(title(), "Two");
    server.rows = [];
    await act(() => todos.refresh());
    await waitFor(() => expect(server.titles()).toEqual(["Two"]));
    expect(title().props.value).toBe("Two");

    server.rows = [];
    await act(() => todos.refresh());
    expect(await screen.findByText("This to-do is gone")).toBeOnTheScreen();
});

test("the day, the reminder and the tag are shown, and a tap changes them", async () => {
    const server = new FakeTodoServer();
    server.tags = [{ categoryId: 3, name: "Sales", color: "#3b82f6" }];
    const row = server.add("One", { categoryId: 3 });
    await show(server, row.itemId);
    expect(screen.getByRole("button", { name: "Tag, Sales" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /^Day, / })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Reminder, None" }));
    expect(mockPush).toHaveBeenLastCalledWith(`/remind?todoId=${row.itemId}`);
});

test("one from an earlier day says so with the word of the list", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One", { localDate: dateOf(Date.now() - 24 * 3_600_000) });
    await show(server, row.itemId);
    expect(screen.getByRole("button", { name: "Day, Yesterday" })).toBeOnTheScreen();
});

test("a deleted one closes its sheet", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    const { todos } = await show(server, row.itemId);
    await fireEvent.press(screen.getByRole("menuitem", { name: "Delete" }));
    expect(mockBack).toHaveBeenCalled();
    expect(todos.get().todos).toEqual([]);
});

test("a reminder is set and taken away, also without a connection", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    const { todos, clock } = await show(server, row.itemId);
    clock.now = Date.now();
    server.up = false;
    await render(<TodoRemindScreen id={String(row.itemId)} />);
    expect(screen.getByText("It comes to your inbox.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: /^In 1 hour/ }));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(todos.get().todos[0]!.remindAt).toBeGreaterThan(Date.now());
    server.up = true;
    await act(() => todos.onConnected());
    expect(server.reminders.size).toBe(1);
    await fireEvent.press(screen.getByRole("button", { name: "Remove reminder" }));
    await waitFor(() => expect(server.reminders.size).toBe(0));
});

describe("opened by a link", () => {
    const old = { localDate: "2026-03-04", isCompleted: true, tsCompletedAt: "2026-03-04T09:00Z" };

    test("one that was done long ago is found, with its parts", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Book the hall", old);
        server.add("Ask for the price", { ...old, parentItemId: row.itemId });
        await show(server, row.itemId);
        expect(await screen.findByDisplayValue("Book the hall")).toBeOnTheScreen();
        expect(screen.getByDisplayValue("Ask for the price")).toBeOnTheScreen();
    });

    test("one that is gone says so, and not before that was asked", async () => {
        const server = new FakeTodoServer();
        await show(server, 999);
        expect(await screen.findByText("This to-do isn’t available")).toBeOnTheScreen();
        expect(server.calls).toContainEqual(
            expect.objectContaining({ method: "GET", path: "/api/v2/todo/items/999/" })
        );
    });

    test("a failure after it was found is not taken for a deleted one", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Book the hall", old);
        const { get } = server.api;
        server.api.get = (path, query) => {
            if ((query as { whole_days?: string } | undefined)?.whole_days)
                return Promise.reject(new ApiError("server", 502));
            return get(path, query);
        };
        await show(server, row.itemId);
        const again = await screen.findByRole("button", { name: "Try again" });
        server.api.get = get;
        await fireEvent.press(again);
        expect(await screen.findByDisplayValue("Book the hall")).toBeOnTheScreen();
    });

    test("without a connection it cannot be known, and another try finds it", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Book the hall", old);
        server.up = false;
        await show(server, row.itemId);
        const again = await screen.findByRole("button", { name: "Try again" });
        expect(screen.queryByText("This to-do isn’t available")).toBeNull();
        server.up = true;
        await fireEvent.press(again);
        expect(await screen.findByDisplayValue("Book the hall")).toBeOnTheScreen();
    });
});

test("a tick by mistake is taken back whole: parts and reminder too", async () => {
    const server = new FakeTodoServer();
    const row = server.add("Plan the visit");
    const [open, done] = [
        server.add("Book a room", { parentItemId: row.itemId }),
        server.add("Ask Priya", { parentItemId: row.itemId, isCompleted: true }),
    ];
    server.reminders.set(row.itemId, Date.UTC(2027, 0, 5));
    const { todos } = await show(server, row.itemId);
    const circle = () => screen.getByRole("checkbox", { name: "Plan the visit" });
    // A sub-item that is typed and not added yet belongs to it as well.
    await type(adding(), "Call Clara");
    await fireEvent.press(circle());
    await act(() => todos.flush());
    expect(server.rows.map((one) => one.isCompleted)).toEqual([true, true, true, true]);
    expect(server.reminders.size).toBe(0);
    await fireEvent.press(circle());
    await act(() => todos.flush());
    expect([row, open, done].map((one) => one.isCompleted)).toEqual([false, false, true]);
    expect(server.rows[3]).toMatchObject({ title: "Call Clara", isCompleted: false });
    expect(server.reminders.size).toBe(1);
});

test("notes with a format that come while someone types are not written over", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    const { todos } = await show(server, row.itemId);
    await type(notes(), "From the phone");
    const bold = { type: "text", text: "From the web", styles: { bold: true } };
    row.notes = [{ type: "paragraph", content: [bold] }];
    await act(() => todos.refresh());
    await waitFor(() => expect(row.notes).toHaveLength(2));
    expect(JSON.stringify(row.notes)).toMatch(/From the web.*From the phone/);
});

test("a typed sub-item is kept when the app is left", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    const server = new FakeTodoServer();
    const { todos } = await show(server, server.add("One").itemId);
    await type(adding(), "Buy tape");
    await act(async () => listen.mock.calls.forEach(([, listener]) => listener("background")));
    expect(todos.get().todos.map(({ title: words }) => words)).toContain("Buy tape");
    expect(adding().props.value).toBe("");
});

test("one that was made from a message opens it, and its notes can be changed", async () => {
    const server = new FakeTodoServer();
    const href = "https://genosai.dev/workspace/chat/dm/c1/message/9";
    const made = bodyOf({ text: "Send the plan\nBefore noon", source: { href, from: "From DM" } });
    const row = server.add("Send the plan", { notes: made });
    await show(server, row.itemId);
    expect(notes().props.value).toBe("Before noon");
    expect(screen.queryByText(/genosai\.dev/)).toBeNull();
    await type(notes(), "Before one");
    await fireEvent(notes(), "blur");
    await waitFor(() => expect(JSON.stringify(row.notes)).toContain("Before one"));
    // The way back is still there.
    expect((row.notes as unknown[]).at(-1)).toEqual(made!.at(-1));
    await fireEvent.press(screen.getByRole("button", { name: "From a chat, Open message" }));
    expect(mockDismiss).toHaveBeenCalled();
    expect(mockPush).toHaveBeenLastCalledWith("/chat/c1?messageId=9");
});
