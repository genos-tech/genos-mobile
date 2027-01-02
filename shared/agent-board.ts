/**
 * What the person's own AI apps do in the open team: the Inbox's "Agent work" view, read from the
 * same routes as the web's tab. The last answer is kept on the device, so it is there at once and
 * without a network. A server without the route: there is no such view.
 */
import { type Api, ApiError } from "./api";

type Row = Record<string, unknown>;

export interface BoardUpdate {
    kind: "comment" | "status";
    /** The comment's text, or the new status. */
    value: string;
    at: number;
    /** The person's own AI app, or null when a person wrote it (then `name`). */
    app: string | null;
    name: string | null;
}

export interface BoardRow {
    taskId: string;
    displayId: string;
    title: string;
    projectId: string | null;
    projectName: string;
    app: string | null;
    /** The time the section's words are about; null for planned work. */
    at: number | null;
    /** A day, such as "2026-03-04". */
    due: string | null;
    updates: BoardUpdate[];
}

export const BOARD_LISTS = ["active", "finished", "planned", "unconfirmed"] as const;
export type BoardListName = (typeof BOARD_LISTS)[number];
export type BoardList = { rows: BoardRow[]; total: number };
export type Board = Record<BoardListName, BoardList> & {
    /** This person has connected an AI app at some time. */
    connected: boolean;
    /** The person's date as the server counts it. */
    today: string;
};

/** A question of the last days that has its answer. */
export interface Answer {
    taskId: string;
    commentId: number;
    question: string;
    displayId: string;
    title: string;
    projectId: string | null;
    answer: string;
    answeredAt: number;
    /** The first time one of the person's AI apps was given the answer. */
    pickedUp: { app: string; at: number } | null;
}

declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** A read that takes longer counts as failed, and is tried again: a request sent while the app was
 *  waking could stay open for a minute, with the old numbers on the screen all that time. */
export const READ_LIMIT_MS = 15_000;

const inTime = <T>(reading: Promise<T>): Promise<T> => {
    let timer: number | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError("server")), READ_LIMIT_MS);
    });
    return Promise.race([reading, late]).finally(() => clearTimeout(timer));
};

/** "Active now" is the last half hour, as the server counts it. */
export const ACTIVE_MS = 30 * 60_000;

const isRow = (value: unknown): value is Row =>
    !!value && typeof value === "object" && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => text(value) || null;
const time = (value: unknown): number => Date.parse(text(value)) || 0;
const idOf = (value: unknown): string | null =>
    typeof value === "number" || (typeof value === "string" && value) ? String(value) : null;

const updateOf = (row: Row): BoardUpdate => ({
    kind: row.kind === "status" ? "status" : "comment",
    value: text(row.kind === "status" ? row.status : row.text),
    at: time(row.at),
    app: textOrNull(row.app),
    name: textOrNull(row.name),
});

/* A line starts with what happened, by the same rules as the web's `agentBoard.ts`. Only the line
 * changes: the task keeps the whole comment. */

/** The comment a status change with a reason posts (genos-api `status_comment_text`):
 *  "Status: Open → Closed: <reason>". */
const STATUS = "(?:Open|WIP|Pending|Blocked|Closed|Rejected|Deleted)";
const STATUS_PREFIX = new RegExp(`^Status: ${STATUS} → (${STATUS}): (?=\\S)`);
/** A status change and the comment that says why are written in one go. */
const SAME_WRITE_MS = 60_000;

/** The status has its own line (MIP-4370). Only a comment Genos wrote loses its start: one by the
 *  person's own AI app, or one that came with that very status change. The same words typed by hand
 *  stay as typed. */
const reasonOnly = (update: BoardUpdate, all: BoardUpdate[]): BoardUpdate => {
    const found = update.kind === "comment" ? STATUS_PREFIX.exec(update.value) : null;
    if (!found) return update;
    const generated =
        update.app !== null ||
        all.some(
            (other) =>
                other.kind === "status" &&
                other.value === found[1] &&
                other.name === update.name &&
                // A time that could not be read is 0: two of those are not "one go".
                update.at > 0 &&
                Math.abs(other.at - update.at) < SAME_WRITE_MS
        );
    return generated ? { ...update, value: update.value.slice(found[0].length) } : update;
};

/** The comment Genos posts when it records the answer to an AI app's question (genos-api
 *  `record_answer`), in English whatever the app's language:
 *  "Answer to comment #12 from Sam Lee (Genos): <answer>". The "(where)" is left out when nobody
 *  said where. A name has at most 50 characters and a "where" 60, so the start is whole even in a
 *  line the server cut. */
const ANSWER_PREFIX = /^Answer to comment #\d+ from .{1,50}?(?: \(.{1,60}?\))?: (?=\S)/u;

/** An answer's line is the answer itself (MIP-4402). Nobody types this sentence by hand, so it
 *  goes whoever posted it: a colleague's app may record what you told them. */
const answerOnly = (update: BoardUpdate): BoardUpdate =>
    update.kind === "comment"
        ? { ...update, value: update.value.replace(ANSWER_PREFIX, "") }
        : update;

const updatesOf = (value: unknown): BoardUpdate[] => {
    const all = rowsOf(value).map(updateOf);
    return all.map((update) => answerOnly(reasonOnly(update, all)));
};

const listOf = (value: unknown): BoardList => {
    const list = isRow(value) ? value : {};
    const rows = rowsOf(list.items).flatMap((row): BoardRow[] => {
        const taskId = idOf(row.task_id);
        if (!taskId) return [];
        return [
            {
                taskId,
                displayId: text(row.display_id),
                title: text(row.title),
                projectId: idOf(row.project_id),
                projectName: text(row.project_name),
                app: textOrNull(row.app),
                at: time(row.at) || null,
                due: text(row.due_date).slice(0, 10) || null,
                updates: updatesOf(row.updates),
            },
        ];
    });
    return { rows, total: typeof list.total === "number" ? list.total : rows.length };
};

const answerOf = (row: Row): Answer | null => {
    const taskId = idOf(row.task_id);
    const given = isRow(row.answer) ? row.answer : null;
    const answer = text(given?.choice) || text(given?.text);
    if (!taskId || typeof row.comment_id !== "number" || !answer) return null;
    const picked = isRow(given?.picked_up) ? given.picked_up : null;
    return {
        taskId,
        commentId: row.comment_id,
        question: text(row.question),
        displayId: text(row.display_id),
        title: text(row.task_title),
        projectId: idOf(row.project_id),
        answer,
        answeredAt: time(given?.at),
        pickedUp:
            picked && time(picked.at) ? { app: text(picked.app), at: time(picked.at) } : null,
    };
};

export interface AgentBoardState {
    /** Whether the Inbox has the view. "unknown": the server has not said yet. */
    tab: "unknown" | "on" | "off";
    /** The person has connected an AI app at some time: the Inbox then opens on the view. */
    connected: boolean;
    /** "failed": the last read failed; `board` is the one read before it, if any. */
    status: "loading" | "ready" | "failed";
    board: Board | null;
    answered: Answer[];
    /** When the board was right. */
    asOf: number | null;
    offline: boolean;
}

export interface AgentBoardStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const COPY = "agents.copy";
const TAB = "agents.tab";
const CONNECTED = "agents.connected";

const parsed = (value: string | null): Row | null => {
    try {
        const out: unknown = JSON.parse(value ?? "null");
        return isRow(out) ? out : null;
    } catch {
        return null;
    }
};

export function createAgentBoard({
    store,
    api,
    teamId,
    now = Date.now,
    onError = () => {},
}: {
    store: AgentBoardStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const listeners = new Set<() => void>();
    let state: AgentBoardState = {
        tab: api ? "unknown" : "off",
        connected: false,
        status: "loading",
        board: null,
        answered: [],
        asOf: null,
        offline: false,
    };
    /** The server could not be asked whether it has the view. */
    let unchecked = false;
    /** A slow answer never replaces a newer one. */
    let latest = 0;

    const publish = (change: Partial<AgentBoardState>) => {
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    };
    const keep = (key: string, value: string) => store.setMark(key, value).catch(onError);

    /** Null: this is not the route's answer, as from an older server. */
    async function read(summary: boolean): Promise<Row | null> {
        try {
            const answer = await api!.get<unknown>("/api/v2/agent/board/", {
                team_id: teamId,
                summary: summary ? "1" : undefined,
            });
            return isRow(answer) && typeof answer.connected === "boolean" ? answer : null;
        } catch (error) {
            if (error instanceof ApiError && error.kind === "not-found") return null;
            throw error;
        }
    }

    function gone() {
        publish({ tab: "off", status: "ready", board: null, answered: [], asOf: null });
        publish({ connected: false });
        void keep(CONNECTED, "");
        void keep(TAB, "off");
        void keep(COPY, "");
    }

    function here(connected: boolean) {
        if (state.connected !== connected) {
            publish({ connected });
            void keep(CONNECTED, connected ? "1" : "");
        }
        if (state.tab === "on") return;
        publish({ tab: "on" });
        void keep(TAB, "on");
    }

    return {
        get: () => state,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What the device has, before the server is asked. */
        async open(): Promise<void> {
            if (!api) return;
            const [tab, connected, copy] = await Promise.all([
                store.mark(TAB),
                store.mark(CONNECTED),
                store.mark(COPY),
            ]);
            const kept = parsed(copy);
            publish({
                tab: tab === "on" || tab === "off" ? tab : "unknown",
                connected: connected === "1",
                ...(isRow(kept?.board) && {
                    status: "ready" as const,
                    board: kept.board as unknown as Board,
                    answered: rowsOf(kept.answered) as unknown as Answer[],
                    asOf: Number(kept.asOf) || null,
                }),
            });
        },

        /** Whether the server has the view: one small read. */
        async check(): Promise<void> {
            if (!api) return;
            unchecked = false;
            try {
                const summary = await read(true);
                if (summary) here(summary.connected === true);
                else gone();
            } catch (error) {
                unchecked = true;
                onError(error);
            }
        },

        /**
         * A connection came back: what could not be read is read now. Nothing else, so that the
         * app's first requests are not more than they were.
         */
        async onConnected(): Promise<void> {
            if (state.status === "failed") await this.refresh();
            else if (unchecked) await this.check();
        },

        /** Tapped by the person: the screen shows at once that it is on its way. */
        retry(): Promise<void> {
            publish({ status: "loading" });
            return this.refresh();
        },

        async refresh(): Promise<void> {
            if (!api) return;
            const ticket = ++latest;
            try {
                // The answers are a help beside the board: it is shown without waiting for them.
                const asking = inTime(
                    api.get<unknown>("/api/v2/task/questions/open/", {
                        team_id: teamId,
                        include_answered: "1",
                    })
                ).catch(() => null);
                const answer = await inTime(read(false));
                if (ticket !== latest) return;
                if (!answer) return gone();
                here(answer.connected === true);
                const board: Board = {
                    connected: answer.connected === true,
                    today: text(answer.today),
                    active: listOf(answer.active),
                    finished: listOf(answer.finished),
                    planned: listOf(answer.planned),
                    unconfirmed: listOf(answer.unconfirmed),
                };
                const asOf = now();
                publish({ status: "ready", board, asOf, offline: false });
                const questions = await asking;
                if (ticket !== latest) return;
                const answered =
                    isRow(questions) && Array.isArray(questions.answered)
                        ? rowsOf(questions.answered).flatMap((row) => answerOf(row) ?? [])
                        : state.answered;
                publish({ answered });
                await keep(COPY, JSON.stringify({ board, answered, asOf }));
            } catch (error) {
                if (ticket !== latest) return;
                onError(error);
                publish({
                    status: "failed",
                    offline: error instanceof ApiError && error.kind === "offline",
                });
            }
        },
    };
}

export type AgentBoard = ReturnType<typeof createAgentBoard>;
