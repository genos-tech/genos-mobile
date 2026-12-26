/** A choice of a day, in the one sheet for it. What is asked stays here, as for `openPick`. */
import type { useRouter } from "expo-router";

export interface DayRequest {
    title: string;
    /** The day that is set, such as "2026-03-04". */
    day: string | null;
    /** The words for no day at all, where that is allowed. */
    none?: string;
    /** No day before today can be chosen. */
    ahead?: boolean;
    onPick: (day: string | null) => void;
}

let request: DayRequest | null = null;

export function openDay(router: ReturnType<typeof useRouter>, next: DayRequest): void {
    request = next;
    router.push("/day");
}

export const currentDay = (): DayRequest | null => request;

const inDays = (from: string, days: number) => {
    const [year, month, day] = from.split("-").map(Number) as [number, number, number];
    return new Date(year, month - 1, day + days, 12);
};
const two = (part: number) => String(part).padStart(2, "0");
const written = (date: Date) =>
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** Today, tomorrow and next Monday: on a Sunday the last two are one. */
export function quickDays(today: string): string[] {
    const monday = (8 - inDays(today, 0).getDay()) % 7 || 7;
    return [...new Set([0, 1, monday])].map((days) => written(inDays(today, days)));
}

/**
 * Whether the calendar only turned to another month, with its wheel. It tells of that as if the
 * same day of that month was chosen, or the last one where the month is shorter. A day before
 * `least` becomes that one.
 */
export function onlyTurned(from: string, to: string, least?: string): boolean {
    if (from.slice(0, 7) === to.slice(0, 7)) return false;
    const [year, month, day] = to.split("-").map(Number) as [number, number, number];
    const same = Math.min(Number(from.slice(8)), new Date(year, month, 0).getDate());
    return day === same || (to === least && same < day);
}
