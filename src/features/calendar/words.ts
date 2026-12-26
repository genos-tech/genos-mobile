/** How an event is put into words, the same in the list and on its own screen. */
import { useLocales } from "expo-localization";
import { useMemo } from "react";
import { I18nManager } from "react-native";

import { appLocale, useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { addDays, type CalendarEvent, dayOf, timeOf } from "@shared/calendar";
import { format } from "@shared/format";

/** A day of the calendar at noon, which is the same day in every time zone near the person's. */
const noon = (day: string): number => new Date(`${day}T12:00:00`).getTime();

export function useCalendarWords() {
    const t = useMessages();
    const times = useTimes();
    const locale = appLocale(useLocales())?.languageTag ?? "en";
    return useMemo(() => {
        const long = new Intl.DateTimeFormat(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
        });
        const short = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
        /** "Today", "Tomorrow", else "Monday, 29 December". */
        const day = (value: string, today: string): string =>
            value === today
                ? t.time.today
                : value === addDays(today, 1)
                  ? t.time.tomorrow
                  : long.format(noon(value));
        return {
            day,
            title: (event: CalendarEvent): string =>
                event.title || (event.busy ? t.calendar.busy : t.calendar.noTitle),
            /** The two lines of the time column of a day: its start and its end. */
            column(event: CalendarEvent, on: string): [string, string] {
                if (event.allDay) return [t.calendar.allDay, ""];
                const first = dayOf(event.start);
                const last = dayOf(Math.max(event.end - 1, event.start));
                const starts = times.clock(event.start);
                const ends = last > on ? short.format(event.end) : times.clock(event.end);
                // It began on a day before: only its end says something here.
                // An arrow does not turn with the layout by itself.
                return first < on ? [I18nManager.isRTL ? "←" : "→", ends] : [starts, ends];
            },
            /** The day and the time in full, for the event's own screen. */
            when(event: CalendarEvent, today: string): string[] {
                if (event.allDay) {
                    const days =
                        event.lastDay === event.firstDay
                            ? day(event.firstDay, today)
                            : `${day(event.firstDay, today)} – ${day(event.lastDay, today)}`;
                    return [days, t.calendar.allDay];
                }
                const first = dayOf(event.start);
                const last = dayOf(Math.max(event.end - 1, event.start));
                if (first === last) {
                    return [
                        day(first, today),
                        `${times.clock(event.start)} – ${times.clock(event.end)}`,
                    ];
                }
                return [
                    `${day(first, today)} ${times.clock(event.start)}`,
                    `${day(last, today)} ${times.clock(event.end)}`,
                ];
            },
            /** "Now", or "In 8 min" for one about to start. */
            soon(event: CalendarEvent, now: number): string {
                const at = timeOf(event, now);
                if (at === "now") return t.calendar.now;
                if (at !== "soon") return "";
                const count = Math.max(1, Math.round((event.start - now) / 60_000));
                return format(t.calendar.inMinutes, { count });
            },
        };
    }, [t, times, locale]);
}
