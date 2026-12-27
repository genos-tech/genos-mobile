/**
 * The repeat of a project task: what genos-api says of it, what is sent to change it, and which
 * dates a rule has. The server decides which tasks it creates; the dates here follow the same
 * rules, so that a screen can say what a rule means before it is saved.
 *
 * The server sends `repeat` only while the feature is switched on there. A task or a row without
 * the key shows nothing of it; `null` means that it does not repeat.
 */
export const FREQUENCIES = ["daily", "weekdays", "weekly", "monthly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
/** How many days before its date a weekly or monthly task can be created. */
export const DAYS_BEFORE = [0, 1, 3, 7];

export interface RepeatRule {
    frequency: Frequency;
    /** 0 is Monday, 6 is Sunday. */
    weekdays: number[];
    monthDay: number | null;
    daysBefore: number;
}

/** What a row of a list knows. */
export interface TaskRepeatBrief extends RepeatRule {
    paused: boolean;
    /** The date that this task is for. */
    date: string;
}

/** What the page of the task knows. */
export interface TaskRepeat extends TaskRepeatBrief {
    pausedReason: string | null;
    /** The date of the next task. Null while it is paused. */
    nextDate: string | null;
    /** Where the repeat lives: its days are counted there. */
    timeZone: string;
    /** `taskId` is null where this person may not open the newest of them. */
    earlierOpen: { count: number; taskId: string | null } | null;
}

/** Why the server did not do it. */
export type RepeatRefusal =
    | "plan_required"
    | "not_on_project"
    | "too_many_repeats"
    | "too_many_open"
    | "no_repeat"
    | "archived"
    | "no_access";

/** The codes the server names itself. */
export const NAMED_REFUSALS: readonly string[] = [
    "plan_required",
    "not_on_project",
    "too_many_repeats",
    "too_many_open",
    "no_repeat",
    "archived",
];

export interface RepeatAnswer {
    repeat: TaskRepeat | null;
    /** False: this person can pause and stop it, but not set, change or resume it. */
    planAllows: boolean;
}

type Raw = Record<string, unknown>;
const isDay = (value: unknown): value is string =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** A frequency that this version does not know reads as no repeat: it would be said wrongly. */
export function toRepeatBrief(value: unknown): TaskRepeatBrief | null {
    if (value === null || typeof value !== "object") return null;
    const raw = value as Raw;
    const frequency = FREQUENCIES.find((one) => one === raw.frequency);
    if (!frequency) return null;
    return {
        frequency,
        weekdays: Array.isArray(raw.weekdays)
            ? raw.weekdays.filter(
                  (day): day is number => Number.isInteger(day) && day >= 0 && day <= 6
              )
            : [],
        monthDay: typeof raw.monthDay === "number" ? raw.monthDay : null,
        daysBefore: typeof raw.daysBefore === "number" ? raw.daysBefore : 0,
        paused: raw.state === "paused",
        date: isDay(raw.date) ? raw.date : "",
    };
}

export function toRepeat(value: unknown): TaskRepeat | null {
    const brief = toRepeatBrief(value);
    if (!brief) return null;
    const raw = value as Raw;
    const earlier = raw.earlierOpen as Raw | null | undefined;
    const count = typeof earlier?.count === "number" ? earlier.count : 0;
    const taskId = typeof earlier?.taskId === "number" ? String(earlier.taskId) : null;
    return {
        ...brief,
        pausedReason: typeof raw.pausedReason === "string" ? raw.pausedReason : null,
        nextDate: isDay(raw.nextDate) ? raw.nextDate : null,
        timeZone: typeof raw.timeZone === "string" ? raw.timeZone : "",
        earlierOpen: count > 0 ? { count, taskId } : null,
    };
}

/** Only what the frequency uses: the server refuses the rest. */
export const ruleBody = ({ frequency, weekdays, monthDay, daysBefore }: RepeatRule) => ({
    frequency,
    ...(frequency === "weekly" ? { weekdays: [...weekdays].sort((a, b) => a - b) } : {}),
    ...(frequency === "monthly" ? { monthDay } : {}),
    ...(frequency === "weekly" || frequency === "monthly" ? { daysBefore } : {}),
});

export const sameRule = (a: RepeatRule, b: RepeatRule): boolean =>
    JSON.stringify(ruleBody(a)) === JSON.stringify(ruleBody(b));

// ---- dates: "2026-03-04", counted in UTC, so that no time zone or clock change moves them --------

const DAY_MS = 86_400_000;
const toMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, days: number): string =>
    new Date(toMs(day) + days * DAY_MS).toISOString().slice(0, 10);

/** 0 is Monday, 6 is Sunday. */
export const weekdayOf = (day: string): number => (new Date(toMs(day)).getUTCDay() + 6) % 7;
export const monthDayOf = (day: string): number => Number(day.slice(8, 10));

/** Does the rule have a date on this day? A month that is too short uses its last day. */
function isOn(rule: RepeatRule, day: string): boolean {
    switch (rule.frequency) {
        case "daily":
            return true;
        case "weekdays":
            return weekdayOf(day) < 5;
        case "weekly":
            return rule.weekdays.includes(weekdayOf(day));
        case "monthly": {
            const last = monthDayOf(addDays(day, 1)) === 1;
            const date = monthDayOf(day);
            return date === rule.monthDay || (last && date < (rule.monthDay ?? 0));
        }
    }
}

/** The rule is complete enough to have dates. */
export const isWholeRule = (rule: RepeatRule): boolean =>
    rule.frequency === "weekly"
        ? rule.weekdays.length > 0
        : rule.frequency !== "monthly" ||
          (rule.monthDay !== null && rule.monthDay >= 1 && rule.monthDay <= 31);

/** Two dates of a rule are at most 31 days apart. */
const WINDOW = 32;

/** The rule's first `count` dates after `after`. */
export function datesAfter(rule: RepeatRule, after: string, count: number): string[] {
    if (!isWholeRule(rule)) return [];
    const dates: string[] = [];
    for (let i = 1; i <= WINDOW * count && dates.length < count; i += 1) {
        const day = addDays(after, i);
        if (isOn(rule, day)) dates.push(day);
    }
    return dates;
}

function lastBefore(rule: RepeatRule, before: string): string | null {
    for (let i = 1; i <= WINDOW; i += 1) {
        const day = addDays(before, -i);
        if (isOn(rule, day)) return day;
    }
    return null;
}

/**
 * The due dates of the next tasks under `rule`: the first ones after the newest task of the
 * repeat that have not passed. `repeat` is the one the task has now, if any; the newest task may
 * be another one than the task on the screen, and `nextDate` tells how far the repeat has come.
 */
export function nextDates(
    rule: RepeatRule,
    today: string,
    due: string | null,
    repeat: TaskRepeat | null,
    count: number
): string[] {
    const from = [
        addDays(today, -1),
        repeat?.date || due || today,
        repeat?.nextDate ? lastBefore(repeat, repeat.nextDate) : null,
    ].filter((day): day is string => !!day);
    return datesAfter(rule, from.sort()[from.length - 1]!, count);
}

/** What the screen starts with: the rule there is, or one that fits the due date. */
export function startRule(repeat: TaskRepeat | null, day: string): RepeatRule {
    return {
        frequency: repeat?.frequency ?? "monthly",
        weekdays: repeat?.weekdays.length ? repeat.weekdays : [weekdayOf(day)],
        monthDay: repeat?.monthDay ?? monthDayOf(day),
        daysBefore: repeat?.daysBefore ?? 0,
    };
}
