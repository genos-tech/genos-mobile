import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ActionSheetIOS } from "react-native";

import { retryData, useDataState } from "@/features/data/data";
import { EarlierScreen, groupOf } from "@/features/ask/earlier-screen";
import { ApiError } from "@shared/api";
import type { Ask, AskSession } from "@shared/ask";

const mockRouter = { back: jest.fn() };
jest.mock("expo-router", () => {
    const { Pressable, TextInput } = jest.requireActual("react-native");
    const Stack = {
        SearchBar: (props: { placeholder: string; onChangeText: (event: object) => void }) => (
            <TextInput
                accessibilityLabel={props.placeholder}
                onChangeText={(text: string) => props.onChangeText({ nativeEvent: { text } })}
            />
        ),
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Button: (props: { accessibilityLabel: string; onPress: () => void }) => (
                <Pressable accessibilityRole="button" {...props} />
            ),
        }),
    };
    return { Stack, Color: {}, useRouter: () => mockRouter };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

const NOW = new Date(2026, 11, 25, 12).getTime();
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).getTime();
const one = (id: string, when: number, more: Partial<AskSession> = {}): AskSession => ({
    id,
    question: `Question ${id}`,
    at: when,
    turns: 1,
    pinned: false,
    ...more,
});

async function open(
    sessions: jest.Mock,
    sessionId: string | null = null,
    turns: { state: string }[] = []
) {
    const ask = {
        subscribe: () => () => {},
        get: () => state,
        sessions,
        open: jest.fn(async (_id: string) => {}),
    };
    const state = { turns, sessionId, draft: "", problem: null, opening: null };
    const data = { ask: ask as unknown as Ask };
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data } as never);
    const onReady = jest.fn();
    await render(<EarlierScreen onReady={onReady} />);
    await act(() => jest.advanceTimersByTime(0));
    return { ask, onReady };
}

beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test("a day is by the calendar, and a pinned one is above all", () => {
    expect(groupOf(one("a", at(25, 0)), NOW)).toBe("today");
    expect(groupOf(one("a", at(24, 23)), NOW)).toBe("yesterday");
    expect(groupOf(one("a", at(23)), NOW)).toBe("before");
    expect(groupOf(one("a", at(1), { pinned: true }), NOW)).toBe("pinned");
});

test("a tap goes on with that conversation, and the open one is only shown", async () => {
    const found = [one("a", at(25), { turns: 2 }), one("b", at(24)), one("c", at(3))];
    const { ask, onReady } = await open(
        jest.fn(async () => found),
        "b"
    );
    expect(onReady).toHaveBeenCalled();
    expect(screen.getAllByRole("header")).toHaveLength(3);
    expect(screen.getByText(/, 2 questions$/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /^Question b/ })).toBeSelected();

    await fireEvent.press(screen.getByRole("button", { name: /^Question a/ }));
    // A second tap comes while the sheet goes away.
    await fireEvent.press(screen.getByRole("button", { name: /^Question a/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(ask.open.mock.calls).toEqual([["a", false]]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("the open one is only shown again, also while it is answered", async () => {
    const sessions = jest.fn(async () => [one("b", at(24))]);
    const { ask } = await open(sessions, "b", [{ state: "running" }]);
    await fireEvent.press(screen.getByRole("button", { name: /^Question b/ }));
    expect(ask.open).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("another one asks before it stops an answer", async () => {
    const sheet = jest.spyOn(ActionSheetIOS, "showActionSheetWithOptions").mockReturnValue();
    const sessions = jest.fn(async () => [one("a", at(24))]);
    const { ask } = await open(sessions, "b", [{ state: "running" }]);
    await fireEvent.press(screen.getByRole("button", { name: /^Question a/ }));
    expect(ask.open).not.toHaveBeenCalled();
    const [{ options }, choose] = sheet.mock.calls[0]!;
    expect(options).toEqual(["Stop the answer", "Cancel"]);
    await act(() => choose(1));
    expect(ask.open).not.toHaveBeenCalled();
    await act(() => choose(0));
    expect(ask.open).toHaveBeenCalledWith("a", false);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("what is kept on the device could not be opened: that is tried again", async () => {
    jest.mocked(useDataState).mockReturnValue({ status: "failed" } as never);
    await render(<EarlierScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retryData).toHaveBeenCalled();
});

test("a search waits for a pause, and the list stays until the answer is there", async () => {
    const answer = Promise.withResolvers<AskSession[]>();
    const sessions = jest.fn(async (words: string) =>
        words ? answer.promise : [one("a", at(25))]
    );
    await open(sessions);
    const field = screen.getByLabelText("Search your questions");
    await fireEvent.changeText(field, "tick");
    await fireEvent.changeText(field, "tickets ");
    await act(() => jest.advanceTimersByTime(300));
    expect(sessions.mock.calls).toEqual([[""], ["tickets"]]);
    expect(screen.getByText("Question a")).toBeOnTheScreen();
    await act(async () => answer.resolve([]));
    expect(screen.getByText("No question with these words")).toBeOnTheScreen();
});

test("nothing asked yet", async () => {
    await open(jest.fn(async () => []));
    expect(screen.getByText("No questions yet")).toBeOnTheScreen();
});

test("not loaded: it can be tried again", async () => {
    const sessions = jest
        .fn()
        .mockRejectedValueOnce(new ApiError("offline"))
        .mockResolvedValue([one("a", at(25))]);
    await open(sessions);
    expect(screen.getByText("Couldn’t load your questions")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    await act(() => jest.advanceTimersByTime(300));
    expect(screen.getByText("Question a")).toBeOnTheScreen();
});
