/**
 * Events of a calendar for the simulator check. Invented, as the rest of the test session, and
 * never part of a release. They stand around the moment of the run, so one is on, one about to
 * start and one over.
 */
import { Settings } from "react-native";

import { ApiError } from "@shared/api";
import {
    addDays,
    CALENDAR_COLORS,
    type CalendarCopy,
    type CalendarEvent,
    type CalendarStore,
    dayOf,
} from "@shared/calendar";

const MINUTE = 60_000;
const [BLUE, , , TEAL] = CALENDAR_COLORS as [string, string, string, string];

export async function fillWithTestCalendar(store: Pick<CalendarStore, "setMark">): Promise<void> {
    const now = Date.now();
    const today = dayOf(now);
    if (Settings.get("genosTestCalendar") === "free") {
        const copy: CalendarCopy = { at: now, events: [], partial: false, reconnect: false };
        return store.setMark("calendar", JSON.stringify(copy));
    }
    const later = (day: number, hour: number) =>
        new Date(`${addDays(today, day)}T${String(hour).padStart(2, "0")}:00:00`).getTime();
    const event = (id: string, more: Partial<CalendarEvent>): CalendarEvent => ({
        key: `test-event-${id}`,
        title: "",
        busy: false,
        allDay: false,
        start: 0,
        end: 0,
        firstDay: "",
        lastDay: "",
        place: "",
        notes: "",
        join: null,
        link: null,
        people: [],
        invited: more.people?.length ?? 0,
        calendar: "Work",
        color: BLUE,
        ...more,
    });
    const person = (name: string, answer: "yes" | "no" | "maybe" | "waiting", me = false) => ({
        name,
        email: `${name.split(" ")[0]!.toLowerCase()}@example.com`,
        answer,
        me,
    });
    const call = "https://meet.google.com/abc-defg-hij";
    const events = [
        event("9", {
            title: "Shop refit",
            allDay: true,
            firstDay: today,
            lastDay: addDays(today, 2),
            color: TEAL,
            calendar: "Stores",
        }),
        event("2", {
            title: "Morning stand-up",
            start: now - 180 * MINUTE,
            end: now - 165 * MINUTE,
        }),
        event("1", {
            title: "Design review: the new opening hours page",
            start: now - 10 * MINUTE,
            end: now + 35 * MINUTE,
            join: call,
            link: "https://calendar.google.com/",
            notes: "Bring the two drafts. Agenda: https://example.com/agenda",
            people: [
                person("Aiko Tanaka", "yes"),
                person("Ben Okafor", "maybe"),
                person("Kei Sato", "yes", true),
                person("Chen Wei", "waiting"),
            ],
        }),
        event("3", {
            title: "1:1",
            start: now + 90 * MINUTE,
            end: now + 120 * MINUTE,
            place: "Room 3",
            people: [person("Aiko Tanaka", "yes"), person("Kei Sato", "yes", true)],
        }),
        event("4", {
            title: "Supplier call",
            start: later(1, 10),
            end: later(1, 11),
            join: call,
            people: [person("Ben Okafor", "yes"), person("Kei Sato", "no", true)],
        }),
        event("5", {
            busy: true,
            start: later(3, 14),
            end: later(3, 15),
            color: TEAL,
            calendar: "Ben Okafor",
        }),
    ];
    const copy: CalendarCopy = { at: now, events, partial: false, reconnect: false };
    await store.setMark("calendar", JSON.stringify(copy));
}

/** `-genosTestCalendar free`: connected, with no events. `none`: as for a person who has not connected Google. */
export const testCalendarLoad = (): (() => Promise<CalendarCopy>) | null =>
    Settings.get("genosTestCalendar") === "none"
        ? () =>
              Promise.reject(
                  new ApiError("rejected", 400, false, false, false, "google_not_connected")
              )
        : null;
