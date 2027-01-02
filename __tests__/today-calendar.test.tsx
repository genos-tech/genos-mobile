/** Today's events above the to-dos (MIP-3998). */
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Dimensions, Linking } from "react-native";

import { TodayCalendar } from "@/features/calendar/today-calendar";
import { type DataState, useDataState } from "@/features/data/data";
import type { CalendarEvent, CalendarState } from "@shared/calendar";

const mockPush = jest.fn();
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        useRouter: () => ({ push: mockPush }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
const mockKept = new Map<string, unknown>();
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: {
        get: (key: string) => mockKept.get(key),
        set: (all: object) =>
            Object.entries(all).forEach(([key, value]) => mockKept.set(key, value)),
    },
}));

const MINUTE = 60_000;
const NOW = new Date().setHours(10, 0, 0, 0);
/** `from` and `to`: minutes from now. */
const event = (id: string, from: number, more: Partial<CalendarEvent> = {}): CalendarEvent => ({
    key: id,
    title: id,
    busy: false,
    allDay: false,
    start: NOW + from * MINUTE,
    end: NOW + (from + 30) * MINUTE,
    firstDay: "",
    lastDay: "",
    place: "Room 3",
    notes: "",
    join: null,
    link: null,
    people: [],
    invited: 0,
    calendar: "Work",
    color: "#4285F4",
    ...more,
});
const copy = (events: CalendarEvent[]) => ({
    at: NOW - MINUTE,
    events,
    partial: false,
    reconnect: false,
});

const opened = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
const window = Dimensions.get("window");
beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.clearAllMocks();
    mockKept.clear();
    // The test machine's own text size is a large one.
    Dimensions.set({ window: { ...window, fontScale: 1 } });
});
afterEach(() => {
    jest.useRealTimers();
    Dimensions.set({ window });
});

async function show(state: Partial<CalendarState>, offline = false) {
    const all: CalendarState = { copy: null, problem: null, loading: false, ...state };
    const calendar = {
        get: () => all,
        subscribe: () => () => {},
        refresh: jest.fn(async () => {}),
        refreshIfOld: jest.fn(async () => {}),
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { calendar, tasks: { subscribe: () => () => {}, isOffline: () => offline } },
    } as unknown as DataState);
    return render(<TodayCalendar />);
}
const line = (name: RegExp) => screen.getByRole("button", { name });

test("the next meeting is one line, with Join while it runs, and opens the days", async () => {
    const call = "https://meet.google.com/abc";
    await show({
        copy: copy([
            event("Over", -120),
            event("Standup", -5, { join: call }),
            event("Said no", 30, { people: [{ name: "Me", email: "m", answer: "no", me: true }] }),
            event("Lunch", 120),
            event("Tomorrow", 24 * 60),
        ]),
    });
    expect(line(/Standup/)).toHaveAccessibleName("Calendar, Now, Standup, 1 more today");
    expect(screen.queryByText("Lunch")).toBeNull();
    expect(screen.getByText("+1")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Join" }));
    expect(opened).toHaveBeenCalledWith(call);
    await fireEvent.press(line(/Standup/));
    expect(mockPush).toHaveBeenLastCalledWith("/calendar");
    expect(screen.queryByText(/as of/)).not.toBeOnTheScreen();
});

test("a meeting later in the day has its time and no Join", async () => {
    await show({ copy: copy([event("Lunch", 120, { join: "https://meet.google.com/abc" })]) });
    expect(line(/Lunch/)).toHaveAccessibleName(/^Calendar, \d+:00.*, Lunch$/);
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
});

test("at a large text size it is the same one line", async () => {
    Dimensions.set({ window: { ...window, fontScale: 2.5 } });
    await show({ copy: copy([1, 2, 3].map((n) => event(`e${n}`, n * 30))) });
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText("+2")).toBeOnTheScreen();
});

test.each([
    [[event("Tomorrow", 24 * 60)], "Calendar, Nothing today"],
    [[event("Over", -120)], "Calendar, No more events today"],
])("a day with nothing left is one row", async (events, name) => {
    await show({ copy: copy(events) });
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await fireEvent.press(screen.getByRole("button", { name }));
    expect(mockPush).toHaveBeenCalledWith("/calendar");
});

test("with an account unread it does not say the day is empty", async () => {
    await show({ copy: { ...copy([]), partial: true, reconnect: true } });
    expect(screen.queryByText(/Nothing today/)).not.toBeOnTheScreen();
    expect(
        screen.getByRole("button", { name: "Calendar, Connect one Google account again" })
    ).toBeOnTheScreen();
});

test("what is stored is shown offline, with when it was read", async () => {
    await show({ copy: copy([event("Lunch", 60)]), problem: "offline" }, true);
    expect(line(/Lunch/)).toBeOnTheScreen();
    expect(screen.getByText(/^as of /)).toBeOnTheScreen();
});

test("nothing is shown before something was read", async () => {
    const view = await show({ loading: true });
    expect(view.toJSON()).toBeNull();
    const failed = await show({ problem: "offline" });
    expect(failed.toJSON()).toBeNull();
});

test.each(["not-connected", "reconnect"] as const)(
    "without a calendar (%s): one row, which closes for good",
    async (problem) => {
        const view = await show({ problem });
        await fireEvent.press(
            screen.getByRole("button", { name: "Connect Google Calendar on the web" })
        );
        expect(opened).toHaveBeenCalledWith(expect.stringContaining("/workspace/integrations"));
        await fireEvent.press(screen.getByRole("button", { name: "Don’t show this again" }));
        expect(view.toJSON()).toBeNull();
        await view.unmount();
        expect((await show({ problem })).toJSON()).toBeNull();
    }
);
