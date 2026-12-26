/**
 * On which days a repeating to-do is due, by the same reading of its rule as the web app. No
 * library: the web app writes only these few forms.
 */
const DAY_MS = 86_400_000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** A yearly one of the last day of February is due again after four years, over 1900 after eight. */
const LOOK_AHEAD = 8 * 366;

/** Days since 1970, so that no change of the clock is in between. Null for what is no day. */
function numberOf(day: string): number | null {
    const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
    return Number.isNaN(at) ? null : at / DAY_MS;
}
const dayAt = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (number: number) => (((number + 4) % 7) + 7) % 7;

interface Rule {
    every: string;
    interval: number;
    weekdays: number[];
    /** The last day, and how many there are at most. Only one of them is set. */
    until: number | null;
    count: number | null;
}

function read(rrule: string): Rule | null {
    if (!/^RRULE:/i.test(rrule)) return null;
    const parts = new Map(
        rrule
            .slice("RRULE:".length)
            .split(";")
            .map((part) => part.split("="))
            .map(([key = "", value = ""]) => [key.trim().toUpperCase(), value.trim()])
    );
    const every = (parts.get("FREQ") ?? "").toUpperCase();
    if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(every)) return null;
    const count = parseInt(parts.get("COUNT") ?? "", 10) || null;
    const until = parts.get("UNTIL") ?? "";
    return {
        every,
        interval: Math.max(parseInt(parts.get("INTERVAL") ?? "", 10) || 1, 1),
        weekdays: (parts.get("BYDAY") ?? "")
            .split(",")
            .map((code) => WEEKDAYS.indexOf(code.trim().toUpperCase()))
            .filter((index) => index >= 0),
        count,
        until: count
            ? null
            : numberOf(`${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`),
    };
}

function isDue(rule: Rule, start: number, day: number): boolean {
    const diff = day - start;
    if (diff < 0 || (rule.until !== null && day > rule.until)) return false;
    /** How many there were before this one. */
    let before: number;
    if (rule.every === "WEEKLY") {
        const own = weekdayOf(start);
        const weekdays = new Set(rule.weekdays.length ? rule.weekdays : [own]);
        // Weeks are counted from the first day, whatever weekday that is.
        const week = Math.floor(diff / 7);
        if (!weekdays.has(weekdayOf(day)) || week % rule.interval) return false;
        before = (week / rule.interval) * weekdays.size;
        for (let one = start + week * 7; one < day; one += 1) {
            if (weekdays.has(weekdayOf(one))) before += 1;
        }
    } else {
        let periods = diff;
        if (rule.every !== "DAILY") {
            const [fromYear, fromMonth, fromDate] = dayAt(start).split("-").map(Number);
            const [year, month, date] = dayAt(day).split("-").map(Number);
            // A month without that day has none: it does not move to another day.
            if (date !== fromDate) return false;
            const months = (year! - fromYear!) * 12 + month! - fromMonth!;
            if (rule.every === "YEARLY" && months % 12) return false;
            periods = rule.every === "YEARLY" ? months / 12 : months;
        }
        if (periods % rule.interval) return false;
        before = periods / rule.interval;
    }
    return rule.count === null || before < rule.count;
}

/** A rule as the person sets it. Weekdays: 0 is Sunday. */
export interface RepeatSpec {
    every: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
    interval: number;
    /** Of a weekly one. None: the weekday of the first day. */
    weekdays: number[];
    ends: { kind: "never" } | { kind: "on"; day: string } | { kind: "after"; count: number };
}

/** Null for a rule that neither app writes. */
export function specOf(rrule: string): RepeatSpec | null {
    const rule = read(rrule);
    if (!rule) return null;
    return {
        every: rule.every as RepeatSpec["every"],
        interval: rule.interval,
        weekdays: rule.weekdays,
        ends: rule.count
            ? { kind: "after", count: rule.count }
            : rule.until !== null
              ? { kind: "on", day: dayAt(rule.until) }
              : { kind: "never" },
    };
}

/** Written as the web app writes it. */
export function ruleOf({ every, interval, weekdays, ends }: RepeatSpec): string {
    const days = every === "WEEKLY" ? [...new Set(weekdays)].sort((a, b) => a - b) : [];
    return `RRULE:${[
        `FREQ=${every}`,
        ...(interval > 1 ? [`INTERVAL=${interval}`] : []),
        ...(days.length ? [`BYDAY=${days.map((day) => WEEKDAYS[day]).join(",")}`] : []),
        ...(ends.kind === "after" ? [`COUNT=${ends.count}`] : []),
        ...(ends.kind === "on" ? [`UNTIL=${ends.day.replaceAll("-", "")}`] : []),
    ].join(";")}`;
}

export const weekdayOfDay = (day: string): number => weekdayOf(numberOf(day) ?? 0);

export function isDueOn(rrule: string, start: string, day: string): boolean {
    const [rule, from, at] = [read(rrule), numberOf(start), numberOf(day)];
    return rule !== null && from !== null && at !== null && isDue(rule, from, at);
}

/** The first day after this one, or null when it is over. */
export function nextDue(rrule: string, start: string, after: string): string | null {
    const [rule, from, at] = [read(rrule), numberOf(start), numberOf(after)];
    if (!rule || from === null || at === null) return null;
    for (let day = Math.max(at + 1, from), left = LOOK_AHEAD; left; day += 1, left -= 1) {
        if (rule.until !== null && day > rule.until) return null;
        if (isDue(rule, from, day)) return dayAt(day);
    }
    return null;
}
