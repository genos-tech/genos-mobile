/** The days and times that are offered in quick capture. */
import { dateOf } from "@/i18n/time";

const MINUTE = 60_000;
const MORNING = 9;

/** Today and the six days after it, such as "2026-03-04". */
export function nextDays(now: number): string[] {
    return Array.from({ length: 7 }, (_, ahead) => {
        const day = new Date(now);
        day.setDate(day.getDate() + ahead);
        return dateOf(day.getTime());
    });
}

const morningIn = (now: number, days: number): number => {
    const day = new Date(now);
    day.setDate(day.getDate() + days);
    return day.setHours(MORNING, 0, 0, 0);
};

/** The same choices as in the web app. */
export function reminderTimes(now = Date.now()) {
    const monday = (8 - new Date(now).getDay()) % 7 || 7;
    return {
        minutes: now + 20 * MINUTE,
        hour: now + 60 * MINUTE,
        hours: now + 180 * MINUTE,
        // On a Sunday both are the same moment.
        mornings: monday === 1 ? [morningIn(now, 1)] : [morningIn(now, 1), morningIn(now, monday)],
    };
}
