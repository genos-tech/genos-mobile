/** Times and days as the person's own language and clock write them. */
import { useCalendars, useLocales } from "expo-localization";
import { useMemo } from "react";

import { appLocale, useMessages } from "./index";

/** Making a formatter is slow, using one is fast, and a list needs one for every row. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions) {
    const key = `${locale} ${JSON.stringify(options)}`;
    let made = formatters.get(key);
    if (!made) {
        try {
            made = new Intl.DateTimeFormat(locale, options);
        } catch {
            // The engine does not know the device's time zone by this name: its own is as good.
            made = new Intl.DateTimeFormat(locale, { ...options, timeZone: undefined });
        }
        formatters.set(key, made);
    }
    return made;
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** Whole days between two moments, by the calendar. Rounded: a day can have 23 or 25 hours. */
export const daysBetween = (from: number, to: number) =>
    Math.round((midnight(to) - midnight(from)) / 86_400_000);

/** A moment's day by the person's own calendar, such as "2026-03-04". */
export function dateOf(at: number): string {
    const day = new Date(at);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** In the middle of a sentence "Tomorrow" is written "tomorrow". */
type Inside = "inside";

export interface Times {
    /** 9:38 */
    clock(at: number): string;
    /** The same where somebody else is. Null for a time zone this phone does not know. */
    clockIn(at: number, zone: string): string | null;
    /** 9:38 today, then "Yesterday", the day of the week, and the date. */
    short(at: number, now: number): string;
    /** The time, with the day when that is not today. */
    moment(at: number, now: number): string;
    /** The heading of a day in a chat: "Today", "Yesterday", "Monday, 2 March". */
    day(at: number, now: number): string;
    /** A day of the calendar, "2027-01-01", in full. It is the same day in every time zone. */
    date(day: string): string;
    /** A day to come: "Today", "Tomorrow", "Fri", and the date when it is a week away or more. */
    coming(at: number, now: number, inside?: Inside): string;
    /** A moment to come, with its day: "Tomorrow 9:00". */
    ahead(at: number, now: number, inside?: Inside): string;
}

export function createTimes(
    locale: string,
    hour12: boolean | undefined,
    words: { today: string; yesterday: string; tomorrow: string },
    /** Part of every format: a formatter keeps the zone it was made in, and people travel. */
    timeZone?: string
): Times {
    const written = (at: number, options: Intl.DateTimeFormatOptions) =>
        formatter(locale, { ...options, timeZone }).format(at);
    const clock = (at: number) => written(at, { hour: "numeric", minute: "2-digit", hour12 });
    return {
        clock,
        clockIn(at, zone) {
            try {
                return new Intl.DateTimeFormat(locale, {
                    hour: "numeric",
                    minute: "2-digit",
                    hour12,
                    timeZone: zone,
                }).format(at);
            } catch {
                return null;
            }
        },
        moment(at, now) {
            const day = daysBetween(at, now) > 0 ? `${this.short(at, now)} ` : "";
            return day + clock(at);
        },
        day(at, now) {
            const days = daysBetween(at, now);
            if (days <= 0) return words.today;
            if (days === 1) return words.yesterday;
            const thisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
            return written(at, {
                weekday: "long",
                day: "numeric",
                month: "long",
                ...(thisYear ? {} : { year: "numeric" }),
            });
        },
        date: (day) =>
            formatter(locale, {
                weekday: "short",
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "UTC",
            }).format(Date.parse(`${day}T00:00:00Z`)),
        coming(at, now, inside) {
            const days = daysBetween(now, at);
            if (days === 0 || days === 1) {
                const word = days ? words.tomorrow : words.today;
                return inside ? word.toLowerCase() : word;
            }
            // One letter, as Japanese writes it, does not read as a day in a sentence.
            const weekday = locale.startsWith("ja") ? "long" : "short";
            if (days > 1 && days < 7) return written(at, { weekday });
            return written(at, { day: "numeric", month: "short" });
        },
        ahead(at, now, inside) {
            return `${this.coming(at, now, inside)} ${clock(at)}`;
        },
        short(at, now) {
            const days = daysBetween(at, now);
            if (days <= 0) return clock(at);
            if (days === 1) return words.yesterday;
            if (days < 7) return written(at, { weekday: "short" });
            const thisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
            return written(at, {
                day: "numeric",
                month: "short",
                ...(thisYear ? {} : { year: "numeric" }),
            });
        },
    };
}

export function useTimes(): Times {
    const locale = appLocale(useLocales())?.languageTag ?? "en";
    const calendar = useCalendars()[0];
    const hours24 = calendar?.uses24hourClock;
    const zone = calendar?.timeZone ?? undefined;
    const words = useMessages().time;
    return useMemo(
        () => createTimes(locale, hours24 == null ? undefined : !hours24, words, zone),
        [locale, hours24, words, zone]
    );
}
