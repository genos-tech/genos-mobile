import { fireEvent, render, screen } from "@testing-library/react-native";

import { onlyTurned, openDay, quickDays } from "@/features/pick/day";
import { DayScreen } from "@/features/pick/day-screen";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a mock cannot import
    const { Pressable } = require("react-native");
    const Toolbar = Object.assign(
        ({ children }: { children: React.ReactNode }) => <>{children}</>,
        {
            Button: ({ accessibilityLabel, onPress }: Record<string, never>) => (
                <Pressable accessibilityRole="button" {...{ accessibilityLabel, onPress }} />
            ),
        }
    );
    return { Color: {}, useRouter: () => mockRouter, Stack: { Toolbar, Screen: () => null } };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
// A Friday.
jest.mock("@/platform/use-today", () => ({
    useToday: () => new Date(2026, 11, 25, 10).getTime(),
}));

const onPick = jest.fn();
const show = async (day: string | null, none?: string) => {
    openDay(mockRouter as never, { title: "Due date", day, none, onPick });
    await render(<DayScreen />);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const turnTo = (year: number, month: number, day: number) =>
    fireEvent(
        screen.getByTestId("calendar"),
        "valueChange",
        {},
        new Date(year, month - 1, day, 12)
    );
beforeEach(() => jest.clearAllMocks());

test("the usual days are one tap, and the one that is set is marked", async () => {
    await show("2026-12-26", "None");
    expect(mockRouter.push).toHaveBeenCalledWith("/day");
    expect(screen.getAllByRole("button").map((one) => one.props.accessibilityState)).toEqual(
        [false, true, false, false].map((selected) => expect.objectContaining({ selected }))
    );
    await fireEvent.press(button("Today"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith("2026-12-25");
    // On its way down it takes no other tap: that would leave the screen under it, too.
    await fireEvent.press(button("None"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledTimes(1);
});

test("no day can be chosen where that is allowed", async () => {
    await show("2026-12-26", "None");
    await fireEvent.press(button("None"));
    expect(onPick).toHaveBeenCalledWith(null);
});

test("the same day again changes nothing, and where a day is needed none is not offered", async () => {
    await show("2026-12-25");
    expect(screen.queryByRole("button", { name: "None" })).toBeNull();
    await fireEvent.press(button("Today"));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
});

test("a day of the calendar is taken at once; its wheel only once the check is pressed", async () => {
    await show(null, "None");
    await turnTo(2027, 1, 25);
    await turnTo(2027, 2, 25);
    // The system tells of the last one twice.
    await turnTo(2027, 2, 25);
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent.press(button(/^Choose, .*Feb/));
    expect(onPick).toHaveBeenCalledWith("2027-02-25");
});

test("a tap on a day in the month that is shown takes it", async () => {
    await show(null, "None");
    await turnTo(2027, 2, 25);
    await turnTo(2027, 2, 9);
    expect(onPick.mock.calls).toEqual([["2027-02-09"]]);
});

test("which days are offered, and what a turned wheel looks like", () => {
    expect(quickDays("2026-12-25")).toEqual(["2026-12-25", "2026-12-26", "2026-12-28"]);
    // A Sunday, and a Monday.
    expect(quickDays("2026-12-27")).toEqual(["2026-12-27", "2026-12-28"]);
    expect(quickDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2027-01-04"]);
    expect(onlyTurned("2027-01-31", "2027-02-28")).toBe(true);
    expect(onlyTurned("2027-01-14", "2028-01-14")).toBe(true);
    expect(onlyTurned("2027-01-14", "2027-02-03")).toBe(false);
    expect(onlyTurned("2027-01-14", "2027-01-15")).toBe(false);
    // Back to this month, where the 10th is over.
    expect(onlyTurned("2027-01-10", "2026-12-25", "2026-12-25")).toBe(true);
    expect(onlyTurned("2027-01-10", "2026-12-28", "2026-12-25")).toBe(false);
});
