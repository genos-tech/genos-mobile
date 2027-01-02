import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { StyleSheet } from "react-native";

import { CaptureScreen, type ForTodo } from "@/features/capture/capture-screen";
import { type DataState, useDataState } from "@/features/data/data";
import { GenosLine } from "@/features/navigation/genos-line";
import { dateOf } from "@/i18n/time";
import { markScreenOpened } from "@/platform/simulator-check";
import * as system from "@/platform/system";
import { ApiError } from "@shared/api";

import { testCapture } from "./helpers/capture";
import { chooseFrom, menuChoices } from "./helpers/menu";
import { picks } from "./helpers/picks";

const mockRouter = { navigate: jest.fn(), back: jest.fn(), push: jest.fn() };
let mockPath = "/";
let mockOffline = false;
let mockFocused = true;
jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    useIsFocused: () => mockFocused,
    Color: {},
    Stack: {
        Screen: ({ options }: { options: { headerTitle: () => React.ReactNode } }) =>
            options.headerTitle(),
    },
    useRouter: () => mockRouter,
    usePathname: () => mockPath,
    get router() {
        return mockRouter;
    },
}));
jest.mock("expo-router/native-tabs", () => ({
    NativeTabs: { BottomAccessory: { usePlacement: () => "regular" } },
}));
jest.mock("expo-haptics", () => ({
    NotificationFeedbackType: { Success: "success", Error: "error" },
    selectionAsync: jest.fn(async () => {}),
    notificationAsync: jest.fn(async () => {}),
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/platform/simulator-check", () => ({
    markCheck: jest.fn(),
    markScreenOpened: jest.fn(),
}));
jest.mock("@/platform/system", () => ({ __esModule: true, hasTabBarAccessory: true }));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/chats/use-chats", () => ({ useIsOffline: () => mockOffline }));
jest.mock("@/features/todos/use-todos", () => ({
    useTodos: () => ({ tags: [{ id: 5, name: "Shop", color: null }] }),
}));

const running: { stop(): void }[] = [];
beforeEach(() => {
    jest.clearAllMocks();
    mockOffline = false;
    mockPath = "/";
    Object.assign(system, { hasTabBarAccessory: true });
});
afterEach(() => running.splice(0).forEach((one) => one.stop()));

async function open(
    before?: (made: Awaited<ReturnType<typeof testCapture>>) => unknown,
    forTodo?: ForTodo
) {
    const made = await testCapture();
    running.push(made.capture);
    const state = { status: "ready", data: { capture: made.capture } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await before?.(made);
    const view = await render(<CaptureScreen forTodo={forTodo} />);
    return { ...made, view };
}
const field = () => screen.getByLabelText("Quick capture");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const type = (text: string) => fireEvent.changeText(field(), text);

test("written, saved, and the sheet closes; the line says it and takes it back", async () => {
    const { sent, capture, view } = await open();
    expect(button("Save")).toBeDisabled();
    await type("Call the print shop");
    await fireEvent.press(button("Save"));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(sent).toMatchObject([{ kind: "todo", text: "Call the print shop" }]);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith("success");
    await view.unmount();

    await render(<GenosLine />);
    expect(screen.getByText(/^Saved to To-Do for/)).toBeOnTheScreen();
    await fireEvent.press(button("Undo"));
    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledWith("/capture"));
    expect(capture.get().draft.text).toBe("Call the print shop");
    expect(screen.getByText("Write something down…")).toBeOnTheScreen();
});

test("undo that takes long does not pull the person back from somewhere else", async () => {
    const { capture, view, link } = await open();
    await type("Call");
    await fireEvent.press(button("Save"));
    await view.unmount();
    const line = await render(<GenosLine />);
    let answer = () => {};
    link.wait = new Promise<void>((resolve) => (answer = resolve));
    await fireEvent.press(button("Undo"));
    expect(screen.getByText("Undoing…")).toBeOnTheScreen();
    mockPath = "/chat/c1";
    await line.rerender(<GenosLine />);
    await act(async () => answer());
    expect(mockRouter.navigate).not.toHaveBeenCalled();
    expect(capture.get().draft.text).toBe("Call");
});

test("the list of people does not open for another project, or after the sheet closed", async () => {
    const { capture, view, link } = await open();
    await fireEvent.press(button("Task"));
    const asked = picks(mockRouter.push);
    for (const leave of [
        () => capture.change({ project: { id: 2, name: "Museum visits" } }),
        // Another sheet is over this one meanwhile.
        async () => {
            mockFocused = false;
            await view.rerender(<CaptureScreen />);
        },
        () => view.unmount(),
    ]) {
        let answer = () => {};
        link.wait = new Promise<void>((resolve) => (answer = resolve));
        await fireEvent.press(button("Assignee, Me"));
        await act(async () => void (await leave()));
        await act(async () => answer());
    }
    mockFocused = true;
    expect(asked).toEqual([]);
});

const tomorrow = () => {
    const day = new Date();
    return dateOf(day.setDate(day.getDate() + 1));
};

test("the sheet closes and opens: the text and the choices are still there", async () => {
    const { capture, view } = await open();
    await fireEvent.press(button("Task"));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
    const asked = picks(mockRouter.push, "Museum visits", "Ben Okafor", tomorrow());
    await type("Danish version");
    await fireEvent.press(await screen.findByRole("button", { name: /^Project, Kiosk launch/ }));
    await fireEvent.press(button("Assignee, Me"));
    await fireEvent.press(button("Due date, No due date"));
    await view.unmount();
    await act(async () => {});

    await render(<CaptureScreen />);
    expect(field()).toHaveDisplayValue("Danish version");
    expect(button("Task")).toBeSelected();
    expect(asked.map(({ title, ticked }) => [title, ticked])).toEqual([
        ["Which project?", ["Kiosk launch"]],
        ["Who does it?", ["Me"]],
        ["Due when?", ["No due date"]],
    ]);
    expect(button("Project, Museum visits")).toBeOnTheScreen();
    expect(button("Assignee, Ben Okafor")).toBeOnTheScreen();
    expect(button("Due date, Tomorrow")).toBeOnTheScreen();
    expect(capture.get().items).toEqual([]);
});

test("a reminder is chosen at its chip, and the one that is set is ticked", async () => {
    const { capture } = await open();
    expect(menuChoices("Reminder").slice(0, 4)).toEqual([
        "No reminder",
        "In 20 minutes",
        "In 1 hour",
        "In 3 hours",
    ]);
    const before = Date.now();
    await chooseFrom("Reminder", "In 1 hour");
    const { remindAt } = capture.get().draft;
    expect(remindAt).toBeGreaterThanOrEqual(before + 3_600_000);
    const ticked = () =>
        (screen.getByLabelText("Reminder").props.groups as { chosen?: boolean }[][])[0]!
            .map(({ chosen }, index) => (chosen ? index : -1))
            .filter((index) => index >= 0);
    expect(ticked()).toEqual([1]);
    await chooseFrom("Reminder", "No reminder");
    expect(capture.get().draft.remindAt).toBeNull();
    expect(ticked()).toEqual([0]);
});

test("the return key saves a to-do and makes a new line in a note", async () => {
    const { sent } = await open();
    await type("Buy tape");
    expect(field()).toHaveProp("submitBehavior", "submit");
    await fireEvent.press(button("Note"));
    expect(field()).toHaveProp("submitBehavior", "newline");
    expect(screen.queryByRole("button", { name: /^Day/ })).toBeNull();
    await fireEvent.press(button("To-Do"));
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(sent).toHaveLength(1));
});

test("a message in the sheet: it says that a link goes along, and closing forgets it", async () => {
    const source = { href: "https://genosai.dev/x", from: "From DM" };
    const { capture, view } = await open(({ capture: one }) =>
        one.take({ kind: "todo", text: "Check it", project: null, source })
    );
    expect(field().props.value).toBe("Check it");
    expect(screen.getByText("With a link to the message")).toBeOnTheScreen();
    await view.unmount();
    expect(capture.get().draft.text).toBe("");
});

test("pressing twice saves once", async () => {
    const { sent } = await open();
    await type("Once");
    await act(async () => {
        // Before the screen could be drawn again.
        const { onSubmitEditing } = field().props;
        onSubmitEditing();
        onSubmitEditing();
    });
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sent).toHaveLength(1);
});

test.each([
    [new ApiError("server", 500), "Not saved. Genos didn’t answer. Your text is still here"],
    [new ApiError("rejected", 400), "Not saved. Genos didn’t accept it. Your text is still here"],
    [
        new ApiError("server", 429, false, false, true),
        "Not saved. Your plan has no room for more of these. Your text is still here",
    ],
])("not saved: the sheet says why and keeps the text", async (refuse, words) => {
    const { link, sent } = await open();
    link.refuse = refuse;
    await type("Try me");
    await fireEvent.press(button("Save"));
    expect(await screen.findByText(words)).toBeOnTheScreen();
    expect(field()).toHaveDisplayValue("Try me");
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith("error");
    link.refuse = null;
    await fireEvent.press(button("Save again"));
    await waitFor(() => expect(sent).toHaveLength(1));
});

test("a task is asked for in words of its own", async () => {
    const { capture } = await open();
    expect(field().props.placeholder).toBe("What do you want to remember?");
    await act(async () => capture.change({ kind: "task" }));
    expect(field().props.placeholder).toBe("What needs to be done?");
});

test("offline: said before, kept, and never called saved", async () => {
    mockOffline = true;
    const { link, capture } = await open();
    link.up = false;
    expect(
        screen.getByText("Offline. Kept on this iPhone until you’re back online")
    ).toBeOnTheScreen();
    await type("Later");
    await fireEvent.press(button("Save"));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(capture.get().items).toHaveLength(1);
    await render(<GenosLine />);
    expect(screen.getByText("Kept on this iPhone")).toBeOnTheScreen();
});

test("a task without a known project is not lost", async () => {
    const { capture } = await open(({ link }) => (link.up = false));
    await fireEvent.press(button("Task"));
    await type("Where to?");
    await fireEvent.press(button("Save"));
    expect(screen.getByText(/^Your projects are not here yet/)).toBeOnTheScreen();
    expect(field()).toHaveDisplayValue("Where to?");
    expect(capture.get().items).toEqual([]);
});

test("one that was refused with the sheet closed is offered again", async () => {
    const { sent, capture } = await open(async ({ capture, link }) => {
        link.refuse = new ApiError("rejected", 400);
        await capture.change({ text: "Odd one" });
        await capture.save(() => false);
        link.refuse = null;
    });
    const line = await render(<GenosLine />);
    expect(screen.getByText("1 text needs a look")).toBeOnTheScreen();
    await line.unmount();
    await render(<CaptureScreen />);
    await chooseFrom("Not saved: Odd one", "Save again");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(capture.get().items).toEqual([]);
});

test("an iPhone without the line: the sheet stays and says it", async () => {
    Object.assign(system, { hasTabBarAccessory: false });
    const { sent } = await open();
    await type("Old phone");
    await fireEvent.press(button("Save"));
    expect(await screen.findByText(/^Saved to To-Do for/)).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(field()).toHaveDisplayValue("");
    await fireEvent.press(button("Undo"));
    await waitFor(() => expect(field()).toHaveDisplayValue("Old phone"));
    expect(sent).toHaveLength(1);
});

test("everything that is pressed is large enough", async () => {
    await open();
    for (const one of screen.getAllByRole("button")) {
        const style = StyleSheet.flatten(one.props.style);
        expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(44);
    }
});

test("it counts as open once it can be written in, without a layout event", async () => {
    const made = await testCapture();
    running.push(made.capture);
    const data = (state: unknown) =>
        jest.mocked(useDataState).mockReturnValue(state as unknown as DataState);
    data({ status: "opening" });
    const view = await render(<CaptureScreen />);
    expect(markScreenOpened).not.toHaveBeenCalled();
    data({ status: "ready", data: { capture: made.capture } });
    await view.rerender(<CaptureScreen />);
    expect(field()).toBeOnTheScreen();
    expect(markScreenOpened).toHaveBeenCalledWith("capture");
});

test("the device's store did not open", async () => {
    jest.mocked(useDataState).mockReturnValue({ status: "failed" });
    await render(<CaptureScreen />);
    expect(button("Try again")).toBeOnTheScreen();
});

test("from the + of the To-Do list it saves a to-do and stays for the next one", async () => {
    const { sent } = await open(undefined, { tagId: null });
    await type("Call the print shop");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(await screen.findByText(/^Saved to To-Do for/)).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(field().props.value).toBe("");
    await type("Book the room");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(sent).toHaveLength(2));
});

test("the next to-do is typed while the server still has the last one", async () => {
    let answer = () => {};
    const { sent } = await open(
        // A block: a promise that is returned here would be waited for.
        ({ link }) => {
            link.wait = new Promise<void>((done) => (answer = done));
        },
        { tagId: 5 }
    );
    await type("Call the print shop");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(field().props.value).toBe(""));
    await type("Book the room");
    expect(field().props.value).toBe("Book the room");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(field().props.value).toBe(""));
    await act(async () => answer());
    await waitFor(() => expect(sent.map((one) => one.text).sort()).toHaveLength(2));
    expect(sent.map((one) => one.tagId)).toEqual([5, 5]);
});

test("with one tag shown on the list it gets that tag, until the tag is taken off", async () => {
    const { sent } = await open(undefined, { tagId: 5 });
    await type("Tagged");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(sent[0]).toMatchObject({ kind: "todo", tagId: 5 }));
    await fireEvent.press(button("Shop"));
    await type("Untagged");
    await fireEvent(field(), "submitEditing");
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.tagId ?? null).toBeNull();
});

test("a task half written becomes a to-do on the + of the list, with its words", async () => {
    await open(({ capture }) => capture.change({ kind: "task", text: "Half written" }), {
        tagId: null,
    });
    expect(field().props.value).toBe("Half written");
    expect(screen.queryByRole("button", { name: /Project/ })).toBeNull();
});

test("a to-do and a task say who sees them", async () => {
    await open();
    expect(screen.getByText("Only you see it")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Task"));
    expect(screen.getByText("People in the project see it")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Note"));
    expect(screen.queryByText(/see it$/)).toBeNull();
});
