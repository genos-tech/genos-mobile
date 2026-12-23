/** Times and days as the person's own language and clock write them. */
import { useCalendars, useLocales } from "expo-localization";
import { useMemo } from "react";

import { useMessages } from "./index";

/** Making a formatter is slow, using one is fast, and a list needs one for every row. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions) {
    const key = `${locale} ${JSON.stringify(options)}`;
    let made = formatters.get(key);
    if (!made) {
        made = new Intl.DateTimeFormat(locale, options);
        formatters.set(key, made);
    }
    return made;
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** Whole days between two moments, by the calendar. Rounded: a day can have 23 or 25 hours. */
export const daysBetween = (from: number, to: number) =>
    Math.round((midnight(to) - midnight(from)) / 86_400_000);

export interface Times {
    /** 9:38 */
    clock(at: number): string;
    /** 9:38 today, then "Yesterday", the day of the week, and the date. */
    short(at: number, now: number): string;
    /** The time, with the day when that is not today. */
    moment(at: number, now: number): string;
}

export function createTimes(
    locale: string,
    hour12: boolean | undefined,
    words: { yesterday: string }
): Times {
    const clock = (at: number) =>
        formatter(locale, { hour: "numeric", minute: "2-digit", hour12 }).format(at);
    return {
        clock,
        moment(at, now) {
            const day = daysBetween(at, now) > 0 ? `${this.short(at, now)} ` : "";
            return day + clock(at);
        },
        short(at, now) {
            const days = daysBetween(at, now);
            if (days <= 0) return clock(at);
            if (days === 1) return words.yesterday;
            if (days < 7) return formatter(locale, { weekday: "short" }).format(at);
            const thisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
            return formatter(locale, {
                day: "numeric",
                month: "short",
                ...(thisYear ? {} : { year: "numeric" }),
            }).format(at);
        },
    };
}

export function useTimes(): Times {
    const locale = useLocales()[0]?.languageTag ?? "en";
    const hours24 = useCalendars()[0]?.uses24hourClock;
    const words = useMessages().time;
    return useMemo(
        () => createTimes(locale, hours24 == null ? undefined : !hours24, words),
        [locale, hours24, words]
    );
}
