/**
 * The two answers on a line of a tidy report (MIP-4100), as on the web: one press, one fix, with
 * Undo. Nothing is shown before the server said so: it reads the task again and refuses one that
 * changed since the report. A result is kept for a week with the person's data in the open team,
 * so that it and its Undo are still there after the app is closed.
 */
import { type Api, ApiError } from "./api";
import { clip } from "./format";
import { STATUSES, type Status } from "./task-server";

const DATE_CODES = ["due_before_start", "due_after_milestone", "due_before_blocker"] as const;
const CODES = [
    "same",
    "under_finished",
    "nothing_blocks",
    "still_waits",
    "all_done",
    "quiet",
    "still_needed",
    "no_place",
    ...DATE_CODES,
] as const;

export interface TidyMove {
    who: "task" | "start" | "due" | "other" | "milestone";
    taskId: number;
    displayId: string;
    /** Empty from a server that does not send it. */
    title: string;
    field: "due_date" | "start_date";
    /** "" when the person picks the day. */
    to: string;
    /** The assignee, when that is not the reader. */
    owner: string;
}

export interface TidyFix {
    code: (typeof CODES)[number];
    /** What the server saw. It goes back with the press, and a task that differs is not touched. */
    seen: string;
    /** "same" only: the second task. */
    otherSeen: string;
    to: Status | null;
    parent: { taskId: number; displayId: string; title: string } | null;
    owner: string;
    /** Open sub-tasks under the task: closing or rejecting it makes them read as finished. */
    below: number;
    /** A milestone: it cannot be moved. */
    milestone: boolean;
    moves: TidyMove[];
}

/** What the answers of one line need. */
export interface TidyLine {
    taskId: number;
    displayId: string;
    title: string;
    fix: TidyFix;
    /** "same": the second task. */
    other: { taskId: number; displayId: string; title: string } | null;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
    !!value && typeof value === "object" && !Array.isArray(value);
const words = (value: unknown, most: number): string =>
    typeof value === "string"
        ? Array.from(value.replace(/\s+/g, " ").trim()).slice(0, most).join("")
        : "";
const int = (value: unknown, least = 1): number | null =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= least ? value : null;
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null =>
    list.includes(value as T) ? (value as T) : null;
const stamp = (value: unknown) =>
    typeof value === "string" && /^[0-9a-f]{16}$/.test(value) ? value : "";
const day = (value: unknown) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    // `2026-02-31` rolls over to March and is refused.
    const at = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value) ? value : "";
};

function moveOf(value: unknown): TidyMove | null {
    if (!isRow(value)) return null;
    const who = oneOf(["task", "start", "due", "other", "milestone"] as const, value.who);
    const field = oneOf(["due_date", "start_date"] as const, value.field);
    const taskId = int(value.task_id);
    if (!who || !field || !taskId) return null;
    return {
        who,
        field,
        taskId,
        displayId: words(value.display_id, 24),
        title: words(value.title, 240),
        to: day(value.to),
        owner: words(value.owner, 100),
    };
}

/** What a button or a sentence calls a task: its title cut short, else its number. */
export const taskName = (task: { title: string; displayId: string }, most = 40): string =>
    clip(task.title, most) || task.displayId;

/** One of two tasks that read alike: by its number when the titles would not tell them apart. */
export const pairName = (
    one: { title: string; displayId: string },
    [a, b]: { title: string }[]
): string => (a!.title === b!.title ? one.displayId : taskName(one));

/** A button is drawn only when everything it sends is whole. */
function fixOf(value: unknown): TidyFix | null {
    if (!isRow(value)) return null;
    const code = oneOf(CODES, value.code);
    const seen = stamp(value.seen);
    const otherSeen = stamp(value.other_seen);
    const to = oneOf(STATUSES, value.to);
    const place = isRow(value.parent) ? value.parent : null;
    const placeId = int(place?.task_id);
    const placeName = words(place?.display_id, 24);
    const moves = (Array.isArray(value.moves) ? value.moves.slice(0, 2) : [])
        .map(moveOf)
        .filter((one): one is TidyMove => one !== null);
    if (!code || !seen) return null;
    const whole =
        code === "same"
            ? !!otherSeen
            : (DATE_CODES as readonly string[]).includes(code)
              ? moves.length === 2
              : code === "no_place" || to !== null;
    if (!whole) return null;
    return {
        code,
        seen,
        otherSeen,
        to,
        parent:
            placeId && placeName
                ? { taskId: placeId, displayId: placeName, title: words(place?.title, 240) }
                : null,
        owner: words(value.owner, 100),
        below: int(value.below) ?? 0,
        milestone: value.milestone === true,
        moves,
    };
}

/** The part of a report's row that its answers need, or null for a line without them. */
export function tidyOf(row: Row): TidyLine | null {
    const taskId = row.kind === "task" ? int(row.task_id) : null;
    const fix = taskId ? fixOf(row.fix) : null;
    if (!taskId || !fix) return null;
    const other = isRow(row.other) ? row.other : null;
    const otherId = int(other?.task_id);
    if (fix.code === "same" && !otherId) return null;
    return {
        taskId,
        displayId: words(row.display_id, 24),
        title: words(row.title, 240),
        fix,
        other: otherId
            ? {
                  taskId: otherId,
                  displayId: words(other?.display_id, 24),
                  title: words(other?.title, 240),
              }
            : null,
    };
}

/** What a line's answer says it does. The screen puts it into the person's language. */
export type TidyLabel =
    | { say: "closeIt" | "moveIt" | "keep" | "keepOpen" | "wontDo" | "choosePlace" }
    | { say: "compare" | "different" }
    | { say: "backTo" | "setTo" | "keepAs"; status: Status }
    | { say: "putUnder"; place: string }
    /** One of two dates moves: to `date`, or to a day the person picks. */
    | { say: "date"; move: TidyMove; who: TidyMove["who"]; date: string };

/** What must be asked about first: somebody else's task, or tasks under it. */
export type TidyAsk =
    | { say: "status"; owner: string; status: Status; below: number }
    | { say: "put"; owner: string; place: string }
    | { say: "date"; owner: string; task: string; date: string };

export type TidyRun =
    | { kind: "status"; to: Status }
    | { kind: "put"; parentId: number; place: string }
    | { kind: "date"; move: TidyMove; date: string }
    | { kind: "keep" }
    | { kind: "different" }
    /** Opens something to choose in. */
    | { kind: "pickPlace"; allowNone: boolean }
    | { kind: "pickDate"; move: TidyMove }
    | { kind: "compare" };

export interface TidyAnswer {
    id: string;
    label: TidyLabel;
    ask: TidyAsk | null;
    run: TidyRun;
}

/** The two answers of a line. `today` as "2026-03-04". Neither is the suggested one. */
export function answersOf(line: TidyLine, today: string): TidyAnswer[] {
    const { fix, other } = line;
    const status = (id: string, label: TidyLabel, to: Status): TidyAnswer => {
        const below = to === "Closed" || to === "Rejected" ? fix.below : 0;
        return {
            id,
            label,
            ask:
                below || fix.owner ? { say: "status", owner: fix.owner, status: to, below } : null,
            run: { kind: "status", to },
        };
    };
    const keep = (label: TidyLabel): TidyAnswer => ({
        id: "keep",
        label,
        ask: null,
        run: { kind: "keep" },
    });
    switch (fix.code) {
        case "under_finished":
            return [
                status("close", { say: "closeIt" }, "Closed"),
                fix.milestone
                    ? keep({ say: "keep" })
                    : {
                          id: "move",
                          label: { say: "moveIt" },
                          ask: null,
                          run: { kind: "pickPlace", allowNone: true },
                      },
            ];
        case "quiet":
            return [
                status("back", { say: "backTo", status: "Open" }, "Open"),
                keep({ say: "keep" }),
            ];
        case "still_needed":
            return [keep({ say: "keep" }), status("wont", { say: "wontDo" }, "Rejected")];
        case "nothing_blocks":
            return [
                status("set", { say: "setTo", status: "Open" }, "Open"),
                keep({ say: "keepAs", status: "Blocked" }),
            ];
        case "still_waits":
            return [
                status("set", { say: "setTo", status: "Blocked" }, "Blocked"),
                keep({ say: "keepAs", status: "Open" }),
            ];
        case "all_done":
            return [status("close", { say: "closeIt" }, "Closed"), keep({ say: "keepOpen" })];
        case "no_place": {
            const parent = fix.parent;
            const place = parent ? taskName(parent) : "";
            return [
                parent
                    ? {
                          id: "put",
                          label: { say: "putUnder", place: taskName(parent, 24) },
                          ask: fix.owner ? { say: "put", owner: fix.owner, place } : null,
                          run: { kind: "put", parentId: parent.taskId, place },
                      }
                    : {
                          id: "choose",
                          label: { say: "choosePlace" },
                          ask: null,
                          run: { kind: "pickPlace", allowNone: false },
                      },
                keep({ say: "keep" }),
            ];
        }
        case "same":
            return other
                ? [
                      {
                          id: "compare",
                          label: { say: "compare" },
                          ask: null,
                          run: { kind: "compare" },
                      },
                      {
                          id: "different",
                          label: { say: "different" },
                          ask: null,
                          run: { kind: "different" },
                      },
                  ]
                : [];
        default:
            return fix.moves.map((move) => {
                // A report is a week old at times: a due day that has passed is picked anew.
                const date =
                    move.to && (move.field !== "due_date" || move.to >= today) ? move.to : "";
                // Beside the blocker's id, "Task" would not say which: this one goes by its id.
                const who =
                    fix.code === "due_before_blocker" && move.who === "task" ? "other" : move.who;
                return {
                    id: `${move.taskId}.${move.field}`,
                    label: { say: "date", move, who, date },
                    ask: move.owner
                        ? { say: "date", owner: move.owner, task: taskName(move), date }
                        : null,
                    run: date ? { kind: "date", move, date } : { kind: "pickDate", move },
                };
            });
    }
}

export type TidyDone =
    | { kind: "status"; to: Status }
    /** `place` "": taken out of what it was under. */
    | { kind: "parent"; place: string }
    | { kind: "date"; task: string; date: string; still: boolean }
    /** `remembered` false: the person's answers are not kept. */
    | { kind: "keep"; remembered: boolean; previous: string | null }
    | { kind: "same"; mode: "mark" | "link_only"; task: string }
    | { kind: "different" };

export type TidyPhase =
    | "saving"
    | "done"
    | "undoing"
    | "undone"
    | "changed"
    | "archived"
    | "members"
    | "view-only"
    | "gone"
    | "failed"
    | "undo-failed"
    | "undo-changed";

export interface TidyEntry {
    phase: TidyPhase;
    done?: TidyDone;
    undo?: string;
    /** What each task looks like after an Undo, by id: the report's `seen` is stale then. */
    seen?: Record<string, string>;
    /** The date answers ("task.field") this person was refused: the other one stays. */
    refused?: string[];
    at: number;
}

export interface TidyPlace {
    taskId: number;
    displayId: string;
    title: string;
    milestone: boolean;
}

export interface TidySide {
    taskId: number;
    displayId: string;
    title: string;
    owner: string;
    comments: number;
    subTasks: number;
    status: string;
    seen: string;
}

/** What "Mark as the same" would do, read fresh. */
export interface TidySame {
    mode: "mark" | "link_only";
    why: "" | "other_project" | "kept_finished" | "hidden_waiting" | "would_loop";
    keep: TidySide;
    drop: TidySide;
    subTasks: number;
    waiting: number;
    blockers: number;
    pullRequests: number;
    freed: number;
}

/** Why a read or a press did not go through. */
export function phaseOf(error: unknown): TidyPhase {
    if (!(error instanceof ApiError)) return "failed";
    if (error.status === 404) return "gone";
    if (error.code === "changed") return "changed";
    if (error.code === "archived") return "archived";
    if (error.code === "members_only") return "members";
    if (error.code === "view_only") return "view-only";
    return "failed";
}

export interface TidyStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const KEY = "tidy-answers";
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP = 60;
const kept = (entry: TidyEntry) =>
    entry.phase === "done" || entry.phase === "undone" || entry.phase === "undo-failed";

/** One key per answered line: the question asked, what the server saw and the days it named. */
export const tidyKey = (line: TidyLine): string =>
    [
        line.taskId,
        line.fix.code,
        line.other?.taskId ?? 0,
        line.fix.seen,
        ...line.fix.moves.map((m) => `${m.taskId}=${m.to}`),
    ].join("|");

const DAY_SWITCH = "tidy_report";

export function createTidy(options: {
    store: TidyStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { store, api, teamId, now = Date.now, onError = () => {} } = options;
    let entries: Readonly<Record<string, TidyEntry>> = {};
    let on = false;
    let opened: Promise<void> | null = null;
    const listeners = new Set<() => void>();
    let state = { on, entries };
    const publish = () => {
        state = { on, entries };
        listeners.forEach((listener) => listener());
    };

    const set = (key: string, entry: Omit<TidyEntry, "at"> | null) => {
        const next = { ...entries };
        delete next[key];
        if (entry) next[key] = { ...entry, at: now() };
        entries = next;
        const saved = Object.entries(next)
            // An Undo the app is closed in the middle of can be pressed again.
            .map(([key, one]): [string, TidyEntry] => [
                key,
                one.phase === "undoing" ? { ...one, phase: "undo-failed" } : one,
            ])
            .filter(([, one]) => kept(one))
            .slice(-KEEP);
        store.setMark(KEY, JSON.stringify(saved)).catch(onError);
        publish();
    };

    /** The kept results, and whether the server offers the answers at all. */
    async function read() {
        try {
            const saved = JSON.parse((await store.mark(KEY)) ?? "[]") as [string, TidyEntry][];
            entries = {
                ...Object.fromEntries(
                    saved.filter(([, one]) => kept(one) && now() - one.at < KEEP_MS)
                ),
                ...entries,
            };
            publish();
        } catch (error) {
            onError(error);
        }
    }
    async function ask() {
        if (!api) return;
        try {
            const config = await api.get<Row | null>("/api/v2/runtime-config/");
            on = config?.[DAY_SWITCH] === true;
            publish();
        } catch (error) {
            onError(error);
            // Asked again when a report is opened the next time.
            opened = null;
        }
    }

    const busy = (key: string) => {
        const phase = entries[key]?.phase;
        return phase === "saving" || phase === "undoing" || phase === "done";
    };
    const seenOf = (line: TidyLine) =>
        entries[tidyKey(line)]?.seen?.[line.taskId] ?? line.fix.seen;

    async function post(
        key: string,
        path: string,
        body: Row,
        done: (data: Row) => TidyDone
    ): Promise<void> {
        if (busy(key)) return;
        const { seen, refused = [] } = entries[key] ?? {};
        if (!api) return set(key, { phase: "failed", seen, refused });
        set(key, { phase: "saving", seen, refused });
        try {
            const data = (await api.post<Row>(path, body)) ?? {};
            set(key, {
                phase: "done",
                done: done(data),
                undo: typeof data.undo === "string" ? data.undo : undefined,
            });
        } catch (error) {
            onError(error);
            const phase = phaseOf(error);
            const notMine = phase === "members" || phase === "view-only";
            const date = notMine && body.field ? [`${body.task_id}.${body.field}`] : [];
            set(key, { phase, seen, refused: [...refused, ...date] });
        }
    }

    const markPath = (taskId: number) =>
        `/api/v2/user/memory/marks/${taskId}/?team_id=${encodeURIComponent(teamId)}`;

    return {
        get: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        /** Called when a report with answers is shown, and again when the connection is back. */
        open: () => (opened ??= read().then(ask)),

        setStatus: (line: TidyLine, to: Status) =>
            post(
                tidyKey(line),
                `/api/v2/task/${line.taskId}/tidy-fix/`,
                { code: line.fix.code, seen: seenOf(line), to },
                () => ({ kind: "status", to })
            ),

        /** `parentId` 0 and `place` "": taken out of what it is under. */
        put: (line: TidyLine, parentId: number, place: string) =>
            post(
                tidyKey(line),
                `/api/v2/task/${line.taskId}/tidy-fix/`,
                { code: line.fix.code, seen: seenOf(line), parent_id: parentId },
                () => ({ kind: "parent", place })
            ),

        moveDate(line: TidyLine, move: TidyMove, date: string, picked: boolean) {
            // The other answer names the day this date held when the report was made: a picked
            // day is not written over one that somebody has changed since.
            const was = picked ? line.fix.moves.find((m) => m !== move)?.to : undefined;
            return post(
                tidyKey(line),
                `/api/v2/task/${line.taskId}/tidy-date/`,
                {
                    code: line.fix.code,
                    seen: seenOf(line),
                    task_id: move.taskId,
                    field: move.field,
                    date,
                    picked,
                    ...(was ? { was } : {}),
                },
                (data) => ({
                    kind: "date",
                    task: taskName(move),
                    date,
                    still: data.still === true,
                })
            );
        },

        /** The reports' "Not important" mark: the next report does not ask again. */
        async keep(line: TidyLine) {
            const key = tidyKey(line);
            if (busy(key)) return;
            const seen = entries[key]?.seen;
            if (!api) return set(key, { phase: "failed", seen });
            set(key, { phase: "saving", seen });
            try {
                const data = await api.put<{ previous?: { mark?: string } | string | null }>(
                    markPath(line.taskId),
                    { mark: "not_important", source: "tidy" }
                );
                const previous = data?.previous;
                const mark = typeof previous === "string" ? previous : (previous?.mark ?? null);
                set(key, {
                    phase: "done",
                    done: { kind: "keep", remembered: true, previous: mark },
                    seen,
                });
            } catch (error) {
                onError(error);
                if (error instanceof ApiError && error.code === "recording_off") {
                    set(key, {
                        phase: "done",
                        done: { kind: "keep", remembered: false, previous: null },
                        seen,
                    });
                } else set(key, { phase: phaseOf(error), seen });
            }
        },

        /** "Different": Genos will not pair the two again. Neither task changes. */
        async different(line: TidyLine) {
            const key = tidyKey(line);
            if (busy(key) || !line.other) return;
            const seen = entries[key]?.seen;
            if (!api) return set(key, { phase: "failed", seen });
            set(key, { phase: "saving", seen });
            try {
                await api.post(`/api/v2/task/${line.taskId}/not-same/${line.other.taskId}/`, {});
                set(key, { phase: "done", done: { kind: "different" }, seen });
            } catch (error) {
                onError(error);
                set(key, { phase: phaseOf(error), seen });
            }
        },

        /** `swapped`: the other task is the one rejected. */
        async same(line: TidyLine, swapped: boolean): Promise<TidySame | TidyPhase> {
            const other = line.other;
            if (!api || !other) return "failed";
            const entry = entries[tidyKey(line)];
            const mine = { id: line.taskId, seen: seenOf(line) };
            const theirs = {
                id: other.taskId,
                seen: entry?.seen?.[other.taskId] ?? line.fix.otherSeen,
            };
            const [drop, keep] = swapped ? [theirs, mine] : [mine, theirs];
            try {
                const data = await api.get<Row>(`/api/v2/task/${drop.id}/same-as/${keep.id}/`, {
                    seen: drop.seen,
                    other_seen: keep.seen,
                });
                const side = (value: unknown, seen: string): TidySide => {
                    const row = isRow(value) ? value : {};
                    return {
                        taskId: int(row.task_id) ?? 0,
                        displayId: words(row.display_id, 24),
                        title: words(row.title, 240),
                        owner: words(row.owner, 100),
                        status: words(row.status, 24),
                        comments: int(row.comments) ?? 0,
                        subTasks: int(row.sub_tasks) ?? 0,
                        seen,
                    };
                };
                const why = oneOf(
                    ["other_project", "kept_finished", "hidden_waiting", "would_loop"] as const,
                    data.why
                );
                const read: TidySame = {
                    mode: data.mode === "link_only" ? "link_only" : "mark",
                    why: why ?? "",
                    drop: side(data.drop, drop.seen),
                    keep: side(data.keep, keep.seen),
                    subTasks: int(data.sub_tasks) ?? 0,
                    waiting: int(data.waiting) ?? 0,
                    blockers: int(data.blockers) ?? 0,
                    pullRequests: int(data.pull_requests) ?? 0,
                    freed: int(data.freed) ?? 0,
                };
                return read.drop.taskId && read.keep.taskId ? read : "failed";
            } catch (error) {
                onError(error);
                return phaseOf(error);
            }
        },

        mark: (line: TidyLine, read: TidySame) =>
            post(
                tidyKey(line),
                `/api/v2/task/${read.drop.taskId}/same-as/${read.keep.taskId}/`,
                { seen: read.drop.seen, other_seen: read.keep.seen },
                (data) => ({
                    kind: "same",
                    mode: data.mode === "link_only" ? "link_only" : "mark",
                    task: pairName(read.drop, [read.keep, read.drop]),
                })
            ),

        /** The open milestones and tasks the server would take, found by name or id. */
        async places(
            line: TidyLine,
            query: string
        ): Promise<{ places: TidyPlace[]; more: boolean } | null> {
            if (!api) return null;
            try {
                const data = await api.get<Row>(`/api/v2/task/${line.taskId}/tidy-places/`, {
                    q: query,
                });
                const places = (Array.isArray(data.places) ? data.places : [])
                    .filter(isRow)
                    .flatMap((row) => {
                        const taskId = int(row.task_id);
                        return taskId
                            ? [
                                  {
                                      taskId,
                                      displayId: words(row.display_id, 24),
                                      title: words(row.title, 240),
                                      milestone: row.milestone === true,
                                  },
                              ]
                            : [];
                    });
                return { places, more: data.more === true };
            } catch (error) {
                onError(error);
                return null;
            }
        },

        async undo(line: TidyLine) {
            const key = tidyKey(line);
            const entry = entries[key];
            const done = entry?.done;
            if (!api || !done || (entry.phase !== "done" && entry.phase !== "undo-failed")) return;
            // A mark that could not be kept has nothing to take back.
            if (done.kind === "keep" && !done.remembered) return set(key, null);
            if (done.kind !== "keep" && done.kind !== "different" && !entry.undo) return;
            set(key, { ...entry, phase: "undoing" });
            try {
                if (done.kind === "keep") {
                    if (done.previous) {
                        await api.put(markPath(line.taskId), {
                            mark: done.previous,
                            source: "tidy",
                        });
                    } else await api.delete(markPath(line.taskId));
                    // The task did not change, only the answer.
                    set(key, entry.seen ? { phase: "undone", seen: entry.seen } : null);
                } else if (done.kind === "different") {
                    await api.delete(
                        `/api/v2/task/${line.taskId}/not-same/${line.other!.taskId}/`
                    );
                    set(key, entry.seen ? { phase: "undone", seen: entry.seen } : null);
                } else {
                    const data = await api.post<{ seen?: Record<string, string> }>(
                        "/api/v2/task/tidy-undo/",
                        { undo: entry.undo }
                    );
                    set(key, { phase: "undone", seen: data?.seen });
                }
            } catch (error) {
                onError(error);
                const why = phaseOf(error);
                if (why === "changed") {
                    set(key, { ...entry, phase: "undo-changed", undo: undefined });
                } else if (why === "gone") set(key, { phase: "gone" });
                else set(key, { ...entry, phase: "undo-failed" });
            }
        },
    };
}

export type Tidy = ReturnType<typeof createTidy>;
