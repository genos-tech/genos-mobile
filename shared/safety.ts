/**
 * Report and block: whether the server offers it, whom this person blocked, and sending a report.
 * The list of blocked people is kept on the device, so a block holds without a network too. While
 * the server does not offer it, nothing of it shows and no request for it is made.
 */
import { type Api, ApiError } from "./api";
import { createReportAnswers } from "./report-answers";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export const REPORT_REASONS = [
    "harassment",
    "hate",
    "sexual",
    "spam",
    "private_info",
    "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** What the app's own screens can report. Notes are reported in their editor, the web's. */
export type ReportItem =
    | { kind: "message"; messageId: string }
    | { kind: "task_comment"; taskId: number; commentId: number }
    | { kind: "person"; teamId: string; userId: string }
    | { kind: "assistant_answer"; runId: string; includeQuestion?: true };

export interface Report {
    reason: ReportReason;
    note: string;
    /** To Genos support, not to the team's managers. */
    toSupport: boolean;
}

export type ReportOutcome =
    | { goesTo: "team" | "support" }
    /** "limit": enough for today. "gone": deleted, or no longer open to this person. */
    | { failed: "limit" | "gone" | "offline" | "failed" };

export type BlockOutcome = "done" | "limit" | "offline" | "failed";

export interface Person {
    id: string;
    name: string;
    /** The stored path of their picture. */
    picture: string | null;
    deleted: boolean;
}

export interface Blocked extends Person {
    since: number;
}

/** What a person's page shows. */
export interface Profile extends Person {
    /** Their job title and their team, as far as each is known. */
    detail: string;
    /** Their own line, unless it has run out. */
    status: string;
    joined: number | null;
}

export interface SafetyState {
    /** The server offers report and block. */
    on: boolean;
    /** The newest first. Empty while off. */
    blocked: Blocked[];
    /** The same people, by id. */
    ids: ReadonlySet<string>;
    /** The reasons that the team's managers do not answer. */
    supportReasons: ReadonlySet<string>;
    /** "ready" as soon as there is a list, however old. */
    list: "loading" | "ready" | "failed";
    /** Goes up when a person is newly blocked: what was opened with "Show" closes again. */
    round: number;
}

export interface SafetyStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const KEY = "safety";
const LONGEST_NOTE = 1_000;
/** A server that never says "no more" is stopped here. */
const MOST_PAGES = 100;
const FIRST_PAUSE_MS = 30_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** One row of `GET /api/v3/blocks/`. */
function blockedOf(row: unknown): Blocked[] {
    const { person, blockedAt } = (row ?? {}) as Row;
    const { id, name, avatarImgPath, isDeleted } = (person ?? {}) as Row;
    if (typeof id !== "string") return [];
    return [
        {
            id,
            name: text(name),
            picture: text(avatarImgPath) || null,
            deleted: isDeleted === true,
            since: Date.parse(text(blockedAt)) || 0,
        },
    ];
}

/** One row of the team's members. Only what the page shows: the answer holds more. */
function profileOf(row: Row, at: number): Profile {
    const until = Date.parse(text(row.customStatusExpiry));
    const team = text(row.isExternal === true ? row.homeTeamName : row.teamName);
    return {
        id: text(row.userId),
        name: text(row.userName),
        picture: text(row.avatarImgPath) || null,
        deleted: row.isDeleted === true,
        detail: [text(row.role), team].filter(Boolean).join(", "),
        status: until <= at ? "" : text(row.customStatus),
        joined: Date.parse(text(row.tsJoined)) || null,
    };
}

const OFF = {
    on: false,
    blocked: [],
    ids: new Set<string>(),
    supportReasons: new Set<string>(),
    list: "loading",
} satisfies Partial<SafetyState>;

export function createSafety(options: {
    store: SafetyStore;
    /** Null in a build with no servers. */
    api: Api | null;
    userId: string;
    /** The open team: a person is reported and looked up in it. */
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { store, api, userId: me, teamId, now = Date.now, onError = () => {} } = options;
    let state: SafetyState = { ...OFF, round: 0 };
    const listeners = new Set<() => void>();
    /** Counts the blocks and unblocks made here: a list asked for before one is from before it. */
    let changes = 0;
    let running: Promise<void> | null = null;
    let again = false;
    let timer: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let stopped = false;

    function publish(change: Partial<SafetyState>) {
        if (stopped) return;
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }

    function keep() {
        if (stopped) return;
        const { on, blocked, supportReasons, list } = state;
        // `complete` is false for what was blocked here before the list could be read.
        const value = on
            ? { supportReasons: [...supportReasons], blocked, complete: list === "ready" }
            : null;
        void store.setMark(KEY, JSON.stringify(value)).catch(onError);
    }

    function setList(blocked: Blocked[]) {
        const added = state.list === "ready" && blocked.some(({ id }) => !state.ids.has(id));
        publish({
            blocked,
            ids: new Set(blocked.map(({ id }) => id)),
            list: "ready",
            round: state.round + (added ? 1 : 0),
        });
        keep();
    }

    /** After a block or an unblock made here. */
    function change(blocked: Blocked[]) {
        changes += 1;
        if (state.list === "ready") return setList(blocked);
        // The others are not known: the server's marks still count until the list is read.
        publish({
            blocked,
            ids: new Set(blocked.map(({ id }) => id)),
            round: state.round + 1,
        });
        keep();
        void refresh();
    }

    async function read(from: Api) {
        do {
            again = false;
            const config = await from.get<Row | null>("/api/v2/runtime-config/");
            if (stopped) return;
            if (config?.report_and_block !== true) {
                publish(OFF);
                keep();
                return;
            }
            const reasons = config.report_reasons_to_support;
            publish({
                on: true,
                supportReasons: new Set(Array.isArray(reasons) ? reasons.map(text) : []),
            });
            keep();
            const before = changes;
            const answer = await from.get<{ blocks?: unknown }>("/api/v3/blocks/");
            if (stopped) return;
            if (!Array.isArray(answer?.blocks)) throw new Error("not a list of blocked people");
            if (before !== changes) again = true;
            else setList(answer.blocks.flatMap(blockedOf));
        } while (again);
        pause = FIRST_PAUSE_MS;
    }

    function refresh(): Promise<void> {
        clearTimeout(timer);
        timer = undefined;
        if (!api || stopped) return Promise.resolve();
        if (running) {
            again = true;
            return running;
        }
        running = read(api)
            .catch((error: unknown) => {
                onError(error);
                if (stopped) return;
                if (state.on && state.list === "loading") publish({ list: "failed" });
                timer = setTimeout(() => void refresh(), pause);
                pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
            })
            .finally(() => {
                running = null;
            });
        return running;
    }

    const failure = (error: unknown): "offline" | "failed" => {
        onError(error);
        return error instanceof ApiError && error.kind === "offline" ? "offline" : "failed";
    };

    const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

    return {
        userId: me,
        teamId,
        /** Reading and answering reports, for those who do. */
        answers: createReportAnswers(api, onError),
        get: () => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What is on the device. */
        async open() {
            try {
                const kept = JSON.parse((await store.mark(KEY)) ?? "null") as {
                    supportReasons?: string[];
                    blocked?: Blocked[];
                    complete?: boolean;
                } | null;
                if (!kept) return;
                const blocked = Array.isArray(kept.blocked) ? kept.blocked : [];
                publish({
                    on: true,
                    supportReasons: new Set(kept.supportReasons),
                    blocked,
                    ids: new Set(blocked.map(({ id }) => id)),
                    list: kept.complete ? "ready" : "loading",
                });
            } catch (error) {
                onError(error);
            }
        },

        /** Asks the server: with every new connection, also for whether it offers any of it. */
        refresh,

        onEvent(name: string) {
            // It names nobody: the list is read again.
            if (name === "blocks.changed") void refresh();
        },

        /** Null when the person is not in the open team. Rejects when it cannot be asked. */
        async person(userId: string): Promise<Profile | null> {
            if (!api || stopped) throw new ApiError("offline");
            let cursor: string | undefined;
            for (let page = 0; page < MOST_PAGES; page += 1) {
                const answer = await api.get<{
                    data?: { members?: unknown };
                    has_more?: unknown;
                    next_cursor?: unknown;
                }>("/api/v2/team/getTeamMembers/", { team_id: teamId, limit: "200", cursor });
                const members = answer?.data?.members;
                if (!Array.isArray(members)) throw new ApiError("server");
                const row = (members as (Row | null)[]).find((one) => one?.userId === userId);
                if (row) return profileOf(row, now());
                if (answer.has_more !== true || typeof answer.next_cursor !== "string") break;
                cursor = answer.next_cursor;
            }
            return null;
        },

        async block(person: Person): Promise<BlockOutcome> {
            if (!api || stopped) return "offline";
            try {
                await api.post("/api/v3/blocks/", { userId: person.id });
            } catch (error) {
                return codeOf(error) === "block_limit" ? "limit" : failure(error);
            }
            const others = state.blocked.filter(({ id }) => id !== person.id);
            change([{ ...person, since: now() }, ...others]);
            return "done";
        },

        async unblock(userId: string): Promise<Exclude<BlockOutcome, "limit">> {
            if (!api || stopped) return "offline";
            try {
                await api.delete(`/api/v3/blocks/${encodeURIComponent(userId)}/`);
            } catch (error) {
                return failure(error);
            }
            change(state.blocked.filter(({ id }) => id !== userId));
            return "done";
        },

        async report(item: ReportItem, report: Report): Promise<ReportOutcome> {
            if (!api || stopped) return { failed: "offline" };
            const { reason, note, toSupport } = report;
            try {
                const answer = await api.post<{ report?: { goesTo?: unknown } }>(
                    "/api/v3/reports/",
                    { item, reason, note: note.trim().slice(0, LONGEST_NOTE), toSupport }
                );
                return { goesTo: answer?.report?.goesTo === "support" ? "support" : "team" };
            } catch (error) {
                if (codeOf(error) === "report_limit") return { failed: "limit" };
                if (error instanceof ApiError && error.status === 404) return { failed: "gone" };
                return { failed: failure(error) };
            }
        },

        stop() {
            stopped = true;
            clearTimeout(timer);
        },
    };
}

export type Safety = ReturnType<typeof createSafety>;

/** Calls `changed` when whom this person blocked changes: what the server lists changed with it. */
export function watchBlocks(safety: Safety, changed: () => void): () => void {
    const key = () => [...safety.get().ids].sort().join();
    let last = key();
    return safety.subscribe(() => {
        const now = key();
        if (now === last) return;
        last = now;
        changed();
    });
}
