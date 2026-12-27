import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Linking } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { CalendarScreen } from "@/features/calendar/calendar-screen";
import { EventScreen } from "@/features/calendar/event-screen";
import type { CalendarEvent, CalendarState } from "@shared/calendar";

const mockPush = jest.fn();
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        router: { push: mockPush, navigate: mockPush },
        useRouter: () => ({ push: (to: unknown) => mockPush(to) }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

const MINUTE = 60_000;
/** Ten in the morning of today, so that what is soon is also today. */
const NOW = new Date().setHours(10, 0, 0, 0);
const event = (id: string, more: Partial<CalendarEvent>): CalendarEvent => ({
    key: id,
    title: id,
    busy: false,
    allDay: false,
    start: NOW + 60 * MINUTE,
    end: NOW + 90 * MINUTE,
    firstDay: "",
    lastDay: "",
    place: "",
    notes: "",
    join: null,
    link: null,
    people: [],
    invited: more.people?.length ?? 0,
    calendar: "Work",
    color: "#4285F4",
    ...more,
});
const call = "https://meet.google.com/abc";
const review = event("review", {
    title: "Review",
    start: NOW - 5 * MINUTE,
    join: call,
    notes: "Agenda: https://example.com/a.",
    people: [{ name: "Aiko", email: "aiko@x.com", answer: "yes", me: false }],
});

const opened = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

async function show(what: ReactNode, state: Partial<CalendarState>, offline = false) {
    const all: CalendarState = { copy: null, problem: null, loading: false, ...state };
    let isOffline = offline;
    const watching = new Set<() => void>();
    const calendar = {
        online() {
            isOffline = false;
            watching.forEach((tell) => tell());
        },
        get: () => all,
        subscribe: () => () => {},
        refresh: jest.fn(async () => {}),
        refreshIfOld: jest.fn(async () => {}),
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            calendar,
            tasks: {
                subscribe: (tell: () => void) => {
                    watching.add(tell);
                    return () => void watching.delete(tell);
                },
                isOffline: () => isOffline,
            },
        },
    } as unknown as DataState);
    await render(<>{what}</>);
    return calendar;
}
const copy = (events: CalendarEvent[], partial = false) => ({
    at: NOW,
    events,
    partial,
    reconnect: false,
});

describe("the days", () => {
    test("reads again when it is looked at", async () => {
        const calendar = await show(<CalendarScreen />, { copy: copy([review]) });
        expect(calendar.refreshIfOld).toHaveBeenCalled();
    });

    test("what is on now offers the call; what comes later does not yet", async () => {
        await show(<CalendarScreen />, {
            copy: copy([review, event("later", { title: "Later", join: call })]),
        });
        expect(screen.getAllByRole("button", { name: "Join" })).toHaveLength(1);
        await fireEvent.press(screen.getByRole("button", { name: "Join" }));
        expect(opened).toHaveBeenCalledWith(call);
        expect(mockPush).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByRole("button", { name: /Later/ }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: "/event", params: { id: "later" } });
    });

    test("today says so when it has nothing", async () => {
        const tomorrow = NOW + 24 * 60 * MINUTE;
        await show(<CalendarScreen />, {
            copy: copy([event("next", { start: tomorrow, end: tomorrow + MINUTE })]),
        });
        expect(screen.getByText("Nothing today")).toBeOnTheScreen();
        expect(screen.getByText("Tomorrow")).toBeOnTheScreen();
    });

    test("offline, the copy stays and says from when it is", async () => {
        await show(<CalendarScreen />, { copy: copy([review]) }, true);
        expect(screen.getByText(/^Offline\. Calendar as of /)).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: /Review/ })).toBeOnTheScreen();
    });

    test("without Google it says where to connect", async () => {
        await show(<CalendarScreen />, { problem: "not-connected" });
        expect(screen.getByText("Google Calendar isn’t connected")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: "Open Genos on the web" }));
        expect(opened).toHaveBeenCalledWith(expect.stringContaining("/workspace/integrations"));
    });

    test("an ended connection keeps the events and offers the web", async () => {
        await show(<CalendarScreen />, { copy: copy([review]), problem: "reconnect" });
        expect(screen.getByRole("button", { name: /Review/ })).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Open Genos on the web" })).toBeOnTheScreen();
    });

    test("the connection comes back while it is in front: it is read again", async () => {
        const calendar = await show(<CalendarScreen />, { problem: "offline" }, true);
        expect(calendar.refreshIfOld).toHaveBeenCalledTimes(1);
        await act(async () => calendar.online());
        expect(calendar.refreshIfOld).toHaveBeenCalledTimes(2);
    });

    test("one of two accounts ended: it says so and offers the web", async () => {
        await show(<CalendarScreen />, {
            copy: { ...copy([review], true), reconnect: true },
        });
        expect(screen.getByText("Connect one Google account again")).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Open Genos on the web" })).toBeOnTheScreen();
    });

    test("nothing read and no answer: try again", async () => {
        const calendar = await show(<CalendarScreen />, { problem: "failed" });
        await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
        expect(calendar.refresh).toHaveBeenCalled();
    });
});

describe("one event", () => {
    test("the call, who answered what, and the addresses in its words", async () => {
        await show(<EventScreen id="review" />, { copy: copy([review]) });
        await fireEvent.press(screen.getByRole("button", { name: "Join" }));
        expect(opened).toHaveBeenLastCalledWith(call);
        expect(screen.getByLabelText("Aiko, Going")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("link", { name: "https://example.com/a" }));
        expect(opened).toHaveBeenLastCalledWith("https://example.com/a");
    });

    test("one that is not there says so", async () => {
        await show(<EventScreen id="gone" />, { copy: copy([review]) });
        expect(screen.getByText("Event not found")).toBeOnTheScreen();
    });
});
