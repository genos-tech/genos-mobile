import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { CaptureScreen } from "@/features/capture/capture-screen";
import { type DataState, useDataState } from "@/features/data/data";
import { currentPeek } from "@/features/peek/peek";
import type { SimilarTask } from "@shared/title-hint";

import { testCapture } from "./helpers/capture";

const mockRouter = { back: jest.fn(), push: jest.fn(), dismiss: jest.fn() };
let mockOffline = false;
jest.mock("expo-router", () => ({
    useIsFocused: () => true,
    Color: {},
    Stack: {
        Screen: ({ options }: { options: { headerTitle: () => React.ReactNode } }) =>
            options.headerTitle(),
    },
    useRouter: () => mockRouter,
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

const HOURS: SimilarTask = {
    id: "7",
    displayId: "KSK-7",
    title: "Opening hours text is cut off",
    status: "WIP",
    isMilestone: false,
};
const LINE = /^Looks like Opening hours text is cut off/;

let capture: Awaited<ReturnType<typeof testCapture>>["capture"];
const find = jest.fn<Promise<SimilarTask | null>, [number, string]>();
beforeEach(async () => {
    jest.clearAllMocks();
    mockOffline = false;
    find.mockResolvedValue(HOURS);
    ({ capture } = await testCapture());
    const data = { capture, titleHint: { find } };
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data } as unknown as DataState);
    await render(<CaptureScreen />);
});
afterEach(() => {
    jest.useRealTimers();
    capture.stop();
});

const type = (text: string) => fireEvent.changeText(screen.getByLabelText("Quick capture"), text);
/** The typing pauses, for a moment longer than the app waits. */
const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
const asTask = () => fireEvent.press(screen.getByRole("button", { name: "Task" }));

test("a task that is nearly the same is named once the typing pauses, by its first line", async () => {
    await asTask();
    await type("The opening");
    await type("The opening hours are cut off\nSeen at the front desk");
    expect(find).not.toHaveBeenCalled();
    await pause();
    expect(find.mock.calls).toEqual([[1, "The opening hours are cut off"]]);
    expect(screen.getByRole("button", { name: LINE })).toBeOnTheScreen();
});

test("the line shows the task over the text, and the text is still there", async () => {
    await asTask();
    await type("The opening hours are cut off");
    await pause();
    await fireEvent.press(screen.getByRole("button", { name: LINE }));
    expect(mockRouter.push).toHaveBeenCalledWith("/peek");
    expect(currentPeek()?.peek).toEqual({ kind: "task", id: "7" });
    expect(capture.get().draft.text).toBe("The opening hours are cut off");
    // Opened for good: the sheet goes, and the text waits in it.
    currentPeek()?.open();
    expect(mockRouter.dismiss).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenLastCalledWith("/task/7");
});

test("it never stops the saving", async () => {
    await asTask();
    await type("The opening hours are cut off");
    await pause();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

test("a to-do and a note have none, and it goes with the text", async () => {
    await type("The opening hours are cut off");
    await pause();
    expect(find).not.toHaveBeenCalled();
    await asTask();
    await pause();
    expect(screen.getByRole("button", { name: LINE })).toBeOnTheScreen();
    await type("");
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
});

test("without a network nothing is asked, and the line says offline", async () => {
    mockOffline = true;
    await asTask();
    await type("The opening hours are cut off");
    await pause();
    expect(find).not.toHaveBeenCalled();
    expect(screen.getByText(/^Offline/)).toBeOnTheScreen();
});

test("an answer about an older text is not shown", async () => {
    let answer = (_: SimilarTask | null) => {};
    find.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    find.mockResolvedValue(null);
    await asTask();
    await type("The opening hours are cut off");
    await pause();
    await type("Something else");
    await act(async () => answer(HOURS));
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
});
