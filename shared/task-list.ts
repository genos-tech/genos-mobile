/** How tasks are put in order, filtered and named on the screens. No words of its own. */
import {
    ACTIVE,
    type CustomStatus,
    type Milestone,
    type Sprint,
    type Status,
    STATUSES,
    type TaskRow,
} from "./task-server";

const PRIORITIES: Record<string, number> = {
    critical: 5,
    high: 4,
    normal: 3,
    // An older name of the same.
    medium: 3,
    low: 2,
    minimal: 1,
};

/** 5 for the most urgent, 1 for the least, 0 for none. */
export const urgency = (priority: string | null): number =>
    PRIORITIES[(priority ?? "").toLowerCase()] ?? 0;

/** The start of a day such as "2026-03-04", where the person is. */
export function dayOf(date: string): number {
    const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
    return new Date(year, month - 1, day).getTime();
}

/** Whole days from today, by the calendar: -2 for two days ago. A day can have 23 or 25 hours. */
export const daysUntil = (date: string, today: number): number =>
    Math.round((dayOf(date) - new Date(today).setHours(0, 0, 0, 0)) / 86_400_000);

export type DueTone = "late" | "today" | "plain";
/** Nothing that is finished is late. */
export function dueTone(row: Pick<TaskRow, "due" | "status">, today: number): DueTone {
    if (!row.due || !ACTIVE.includes(row.status)) return "plain";
    const days = daysUntil(row.due, today);
    return days < 0 ? "late" : days === 0 ? "today" : "plain";
}

/** The project's own status that this task reads as, where it has names of its own. */
type Stated = Pick<TaskRow, "status" | "customStatus">;

export function statusRow(row: Stated, names: CustomStatus[] = []): CustomStatus | undefined {
    const own = names.find(({ id, status }) => id === row.customStatus && status === row.status);
    return own ?? names.find(({ status, isDefault }) => isDefault && status === row.status);
}

/** What the project calls the status of this task. */
export function statusName(row: Stated, names: CustomStatus[] = []): string {
    return statusRow(row, names)?.name ?? row.status;
}

export interface StatusChoice {
    name: string;
    status: Status;
    customStatus: number | null;
    /** The one the task has. */
    current: boolean;
    /** The project's own status, where it has names of its own. */
    own?: CustomStatus;
}

/**
 * What the status of this task can be, in the project's own words and order. The one it has is
 * among them, also when the project has turned it off.
 */
export function statusChoices(row: TaskRow, names: CustomStatus[] = []): StatusChoice[] {
    const now = statusRow(row, names);
    if (names.length) {
        return names
            .filter(({ id, isOff, status }) => (!isOff || id === now?.id) && status !== "Deleted")
            .map((own) => ({
                name: own.name,
                status: own.status,
                customStatus: own.id,
                current: own.id === now?.id,
                own,
            }));
    }
    return STATUSES.filter((status) => status !== "Deleted").map((status) => ({
        name: status,
        status,
        customStatus: null,
        current: status === row.status,
    }));
}

const byNumber = (a: TaskRow, b: TaskRow) => Number(b.id) - Number(a.id);
/** The next one due first, then the most urgent, then the newest. */
const byDue = (a: TaskRow, b: TaskRow) =>
    (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
    urgency(b.priority) - urgency(a.priority) ||
    byNumber(a, b);

export type DueGroup = "late" | "today" | "later" | "none";

export interface Group<K extends string> {
    key: K;
    rows: TaskRow[];
}

const grouped = <K extends string>(
    rows: TaskRow[],
    keys: readonly K[],
    keyOf: (row: TaskRow) => K
): Group<K>[] =>
    keys
        .map((key) => ({ key, rows: rows.filter((row) => keyOf(row) === key).sort(byDue) }))
        .filter((group) => group.rows.length);

export const byDay = (rows: TaskRow[], today: number): Group<DueGroup>[] =>
    grouped(rows, ["late", "today", "later", "none"], (row) => {
        if (!row.due) return "none";
        const tone = dueTone(row, today);
        return tone === "plain" ? "later" : tone;
    });

export const byStatus = (rows: TaskRow[]): Group<Status>[] =>
    grouped(rows, ACTIVE, (row) => row.status);

const FINISHED: readonly Status[] = ["Closed", "Rejected", "Deleted"];

/**
 * A closed, rejected or deleted task takes everything under it with it, as in the web app: nobody
 * closes each one by hand. These are the rows that are still open by that rule.
 */
export function stillOpen(rows: TaskRow[]): TaskRow[] {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const milestones = new Map(
        rows.filter((row) => row.isMilestone).map((row) => [row.milestoneId, row])
    );
    const isOpen = (row: TaskRow, seen: Set<string>): boolean => {
        // Two that name each other do not close anything.
        if (seen.has(row.id)) return true;
        seen.add(row.id);
        if (FINISHED.includes(row.status)) return false;
        const parent = row.parentId ? byId.get(row.parentId) : undefined;
        const milestone =
            row.isMilestone || row.milestoneId === null
                ? undefined
                : milestones.get(row.milestoneId);
        return (!parent || isOpen(parent, seen)) && (!milestone || isOpen(milestone, seen));
    };
    return rows.filter((row) => isOpen(row, new Set()));
}

/** The rows that hang under no other row of the list, and how many hang under each of them. */
export function topLevel(rows: TaskRow[]): { rows: TaskRow[]; under: Map<string, number> } {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const milestones = new Map(
        rows.filter((row) => row.isMilestone).map((row) => [row.milestoneId, row])
    );
    const under = new Map<string, number>();
    const top = rows.filter((row) => {
        const milestone =
            row.isMilestone || row.milestoneId === null
                ? undefined
                : milestones.get(row.milestoneId);
        const above = (row.parentId ? byId.get(row.parentId) : undefined) ?? milestone;
        if (!above || above.id === row.id) return true;
        under.set(above.id, (under.get(above.id) ?? 0) + 1);
        return false;
    });
    return { rows: top, under };
}

/** What the person asked to see. "Closed" stands for everything that is finished. */
export type TaskFilter = "all" | "mine" | Exclude<Status, "Rejected" | "Deleted">;

/** The statuses to ask the server for, where it has to be asked. */
export const statusesOf = (filter: TaskFilter): readonly Status[] | undefined =>
    filter === "all" || filter === "mine"
        ? undefined
        : filter === "Closed"
          ? ["Closed", "Rejected"]
          : [filter];

export const matches = (row: TaskRow, filter: TaskFilter, userId: string): boolean =>
    filter === "mine"
        ? row.assignee?.userId === userId
        : (statusesOf(filter)?.includes(row.status) ?? true);

/** Every word of it is in the title or the id, however it is written. */
export function finds(row: TaskRow, query: string): boolean {
    const plain = (value: string) => value.normalize("NFKC").toLocaleLowerCase();
    const where = plain(`${row.displayId} ${row.title}`);
    return plain(query)
        .split(/\s+/)
        .every((word) => where.includes(word.replace(/^#/, "")));
}

/** Finished, or not to be done. */
const over = (one: Pick<Milestone, "status">) =>
    one.status === "Closed" || one.status === "Rejected";

/** The open ones by their due day, those without one last; and the finished ones. */
export function milestonesOf(list: Milestone[]): { open: Milestone[]; closed: Milestone[] } {
    const kept = list.filter((one) => one.status !== "Deleted");
    const last = "9999-99-99";
    return {
        open: kept
            .filter((one) => !over(one))
            .sort((a, b) => (a.due ?? last).localeCompare(b.due ?? last) || a.id - b.id),
        closed: kept.filter(over),
    };
}

/** By the dates, so that it is still right without a connection when one ends. */
export function currentSprint(sprints: Sprint[], today: number): Sprint | null {
    return (
        sprints.find(
            (one) =>
                !one.archived && daysUntil(one.start, today) <= 0 && daysUntil(one.end, today) >= 0
        ) ?? null
    );
}

/** The running one and those that come after it: what a new milestone can go into. */
export const sprintsAhead = (sprints: Sprint[], today: number): Sprint[] =>
    sprints
        .filter((one) => !one.archived && daysUntil(one.end, today) >= 0)
        .sort((a, b) => a.start.localeCompare(b.start));
