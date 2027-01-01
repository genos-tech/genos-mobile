/**
 * One conversation with Genos. It lives as long as the person is signed in, so an answer goes on
 * while another screen is open. Earlier conversations are on the server.
 *
 * Nothing is asked before `send`, and a question the server did not take is back in the field.
 * A conversation can be about a task or a thread, which the server then reads for every question.
 */
import { type Api, ApiError, type OpenStream, type Stream } from "./api";
import {
    type AskCard,
    type AskEvent,
    asCard,
    createLines,
    isValues,
    readEvent,
} from "./ask-events";
import {
    appendRef,
    type AskAbout,
    type AskRef,
    refsIn,
    tokenOf,
    wireMentions,
    wireSkill,
} from "./ask-refs";
import { type NameOf, answerTitle, noteBlocks, saveNote } from "./ask-save";
import { type AskSource, asSources, mergeSources } from "./ask-sources";
import { notUndone, readUndos, undone, type UndoStep } from "./ask-undo";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** Text comes in many small pieces. The screen is drawn again only this often. */
const DRAW_MS = 80;
/**
 * After so long a silence the connection is dead. The server says something at every step, but one
 * step can think for minutes, and closing the connection ends its work.
 */
const SILENCE_MS = 300_000;
/** Typing pauses this long before the text is kept on the device. */
const KEEP_MS = 400;

/** Why a question was not taken. The server's own words speak of buying, so they are not kept. */
export type AskProblem =
    | "consent"
    | "limit"
    | "busy"
    | "away"
    | "offline"
    | "failed"
    /** A skill that wants a look before it runs. That is done on the web. */
    | "skill";

/**
 * The wording of the question about AI that this app shows (`ask.consent` in its words). The
 * server counts a yes only to the wording it knows, so the two change together.
 */
export const AI_CONSENT_VERSION = "2026-12-draft-1";

/** Why an answer has no end. */
export type AskFailure = "failed" | "limit" | "tooLong" | "narrower" | "declined";

export interface AskStep {
    step: number;
    tool: string;
    state: "running" | "done" | "failed";
}

export interface AskTurn {
    id: string;
    question: string;
    /** The Genos skill that it ran. Asked again, it runs again. */
    skill?: { id: string; version_no?: number } | { name: string; optional: true };
    /** What it named. Asked again, it names the same. */
    refs?: AskRef[];
    steps: AskStep[];
    answer: string;
    sources: AskSource[];
    /**
     * "waiting": for a yes or no to `card`. "expired" and "undecided": nobody gave one in time.
     * "settled": it was given somewhere else. "refused": the server never began.
     */
    state:
        | "running"
        | "done"
        | "stopped"
        | "failed"
        | "lost"
        | "waiting"
        | "expired"
        | "undecided"
        | "settled"
        | "refused";
    failure?: AskFailure;
    card?: AskCard;
    /** What the person said to the last card. Kept, because a lost yes may have been heard. */
    decision?: "approve" | "reject";
    /** The server's name for it, by which it is reported, rated and undone. */
    runId?: string;
    /** Good answer (1) or needs work (-1), as said here. */
    rating?: 1 | -1;
    /** The changes it made that can be taken back, the latest first. */
    undo?: UndoStep[];
    /** The note it was saved as, and whether that is under way. */
    noteId?: string;
    /** Goes with every try to save it, so that one whose answer was lost makes no second note. */
    noteKey?: string;
    saving?: boolean;
}

/** A skill that "/" offers. */
export interface AskSkill {
    id: string;
    name: string;
    title: string;
}

/** What a note of an answer is written with. */
export interface NoteWords {
    userId: string;
    /** For a question without words. */
    fallback: string;
    intro: (question: string) => string;
    nameOf: NameOf;
    /** The website's address. */
    web: string;
}

export interface AskState {
    turns: AskTurn[];
    sessionId: string | null;
    draft: string;
    /** Why the last question, or the last yes or no, was not taken. */
    problem: AskProblem | null;
    /** An earlier conversation that is being fetched, or that could not be. */
    opening: AskOpening | null;
    /** The task or thread the conversation is about. */
    about?: AskAbout | null;
    /** What was chosen for the question in the field. Sent while its token is there. */
    picked?: AskRef[];
    /** The conversation is kept at the top of the earlier ones. */
    pinned?: boolean;
}

export interface AskOpening {
    id: string;
    /** "unanswered": the server leaves out a question that it still works on. */
    status: "loading" | "failed" | "gone" | "unanswered";
}

export interface AskSession {
    id: string;
    question: string;
    at: number;
    turns: number;
    /** On the web, where one can be kept at the top. */
    pinned: boolean;
}

export interface AskOptions {
    /** Null in a build with no servers. */
    server: { api: Api; open: OpenStream } | null;
    teamId: string;
    locale: () => string;
    /** The question as it was typed when the app was last open. */
    draft?: string;
    keepDraft: (text: string) => unknown;
    /** A UUID. */
    newId: () => string;
    onError?: (error: unknown) => void;
}

const EMPTY = {
    turns: [],
    sessionId: null,
    problem: null,
    opening: null,
    about: null,
    pinned: false,
};
const RUNS = "/api/v2/agent";
/** The header with the conversation that a question was put into. */
const SESSION = "X-Genos-Session";

const FAILURES: [RegExp, AskFailure][] = [
    [/\bAI credits\b/, "limit"],
    [/conversation has grown too long/, "tooLong"],
    [/safety check|declined to answer/, "declined"],
    [
        /grew too large|too long to write|length limit|final answer in \d+ steps|could not put together/,
        "narrower",
    ],
];

const failureOf = (message: string): AskFailure =>
    FAILURES.find(([pattern]) => pattern.test(message))?.[1] ?? "failed";

/** Where the question is about a task or a thread, as the server names it. */
function scopeOf(about: AskAbout | null | undefined): object {
    if (!about) return {};
    if (about.kind === "task") return { task_context: { task_id: about.taskId } };
    const { chatType, chatId, rootId } = about;
    return { thread_context: { chat_type: chatType, chat_id: chatId, thread_id: rootId } };
}

function problemOf(error: unknown): AskProblem {
    if (!(error instanceof ApiError)) return "failed";
    if (error.code === "ai_consent_required") return "consent";
    if (error.code === "skill_needs_confirmation") return "skill";
    if (error.limitReached) return "limit";
    if (error.status === 429) return "busy";
    if (error.kind === "offline") return "offline";
    return error.kind === "server" ? "away" : "failed";
}

/** The request never left, or was turned away. Anything else leaves open what happened. */
const wasRefused = (error: unknown) =>
    error instanceof ApiError && (error.unsent || Math.floor((error.status ?? 0) / 100) === 4);

const isOver = ({ state }: AskTurn) => state !== "running" && state !== "waiting";

function readSkill(value: unknown): AskTurn["skill"] {
    if (!isValues(value) || typeof value.id !== "string" || !value.id) return undefined;
    const { id, version_no } = value;
    return { id, ...(typeof version_no === "number" && { version_no }) };
}

/** One question of an earlier conversation, as the server tells it. */
function readTurn(value: unknown, index: number, isLast: boolean): AskTurn | null {
    if (!isValues(value) || typeof value.query !== "string") return null;
    const answer = typeof value.answer === "string" ? value.answer : "";
    const error = typeof value.error === "string" ? value.error : "";
    const card = value.status === "awaiting_approval" ? asCard(value.pending_approval) : null;
    const skill = readSkill(value.skill);
    const undo = readUndos(value.undo);
    let state: AskTurn["state"] = "done";
    if (value.status === "awaiting_approval") {
        // Only the last question can still be decided: the others were left behind.
        if (value.approval_expired === true) state = "expired";
        else state = card && isLast ? "waiting" : "undecided";
    } else if (value.status === "cancelled") state = "stopped";
    else if (error) state = "failed";
    else if (value.status === "error") state = "refused";
    return {
        id: typeof value.run_id === "string" ? value.run_id : `earlier-${index}`,
        ...(typeof value.run_id === "string" && { runId: value.run_id }),
        question: value.query,
        ...(skill && { skill }),
        ...(undo.length && { undo }),
        steps: [],
        answer,
        sources: asSources(value.sources),
        state,
        ...(state === "failed" && { failure: failureOf(error) }),
        ...(state === "waiting" && { card: card! }),
    };
}

const readTurns = (value: unknown): AskTurn[] => {
    const rows = Array.isArray(value) ? value : [];
    return rows.flatMap((row, index) => readTurn(row, index, index === rows.length - 1) ?? []);
};

function readSessions(value: unknown): AskSession[] {
    const rows = isValues(value) && Array.isArray(value.sessions) ? value.sessions : [];
    return rows.flatMap((row: unknown): AskSession[] => {
        if (!isValues(row) || typeof row.session_id !== "string") return [];
        return [
            {
                id: row.session_id,
                question: typeof row.first_query === "string" ? row.first_query : "",
                at: Date.parse(String(row.last_active_at)) || 0,
                turns: Number(row.turn_count) || 0,
                pinned: row.is_pinned === true,
            },
        ];
    });
}

export function createAsk({
    server,
    teamId,
    locale,
    draft = "",
    keepDraft,
    newId,
    onError = () => {},
}: AskOptions) {
    let state: AskState = { ...EMPTY, draft };
    let stopped = false;
    let count = 0;
    /** The answer that arrives now. */
    let current: Stream | null = null;
    /** Text that came and is not drawn yet. */
    let undrawn = "";
    let drawing: number | undefined;
    /** Typed, and not kept on the device yet. */
    let unkept: string | null = null;
    let keeping: number | undefined;
    const listeners = new Set<() => void>();

    const publish = (change: Partial<AskState>) => {
        if (stopped) return;
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    };
    const last = () => state.turns.at(-1);
    const setLast = (change: Partial<AskTurn>, more: Partial<AskState> = {}) =>
        publish({ ...more, turns: [...state.turns.slice(0, -1), { ...last()!, ...change }] });

    function draw() {
        clearTimeout(drawing);
        drawing = undefined;
        if (!undrawn) return;
        const text = undrawn;
        undrawn = "";
        setLast({ answer: last()!.answer + text });
    }

    function write(text: string) {
        if (text === state.draft) return;
        publish({ draft: text });
        unkept = text;
        clearTimeout(keeping);
        keeping = setTimeout(keep, KEEP_MS);
    }

    function keep() {
        clearTimeout(keeping);
        if (unkept !== null) void keepDraft(unkept);
        unkept = null;
    }

    /** Ends the answer that arrives now. What came of it stays. */
    function cut(how: Partial<AskTurn>) {
        draw();
        const stream = current;
        current = null;
        stream?.close();
        const turn = last();
        if (turn?.state !== "running") return;
        setLast({
            ...how,
            steps: turn.steps.filter((step) => step.state !== "running"),
        });
    }

    function hear(event: AskEvent) {
        if (event.type === "text") {
            undrawn += event.text;
            drawing ??= setTimeout(draw, DRAW_MS);
            return;
        }
        draw();
        const turn = last()!;
        switch (event.type) {
            case "step": {
                const { type: _, undo, ...step } = event;
                const at = turn.steps.findIndex(
                    (one) => one.step === step.step && one.tool === step.tool
                );
                setLast({
                    steps:
                        at < 0
                            ? [...turn.steps, step]
                            : turn.steps.map((one, index) => (index === at ? step : one)),
                    ...(undo && {
                        undo: [
                            undo,
                            ...(turn.undo ?? []).filter((one) => one.stepId !== undo.stepId),
                        ],
                    }),
                });
                return;
            }
            case "sources":
                setLast({ sources: mergeSources(turn.sources, event.sources) });
                return;
            case "card":
                cut({ state: "waiting", card: event.card, decision: undefined });
                return;
            case "done":
                cut({ state: "done", ...(event.runId && { runId: event.runId }) });
                if (event.sessionId) publish({ sessionId: event.sessionId });
                return;
            case "error":
                cut({ state: "failed", failure: failureOf(event.message) });
        }
    }

    /** Reads one answer to its end. Rejects only when the server did not take the question. */
    async function follow(stream: Stream, onTaken: () => void) {
        const mine = () => current === stream;
        let silence: number | undefined;
        const listen = () => {
            clearTimeout(silence);
            silence = setTimeout(() => mine() && cut({ state: "lost" }), SILENCE_MS);
        };
        current = stream;
        listen();
        try {
            const reply = await stream.reply;
            if (!mine()) return;
            // Told at the start, so an answer that has no end still belongs to a conversation.
            const sessionId = reply.header?.(SESSION);
            if (sessionId) publish({ sessionId });
            onTaken();
            const lines = createLines((line) => {
                const event = mine() && readEvent(line);
                if (event) hear(event);
            });
            try {
                await stream.read((text) => {
                    listen();
                    lines.push(text);
                });
                lines.end();
            } catch {
                // Said below: an answer without its end is a lost one.
            }
            if (mine()) cut({ state: "lost" });
        } catch (error) {
            // Stopped here meanwhile, so it is no news.
            if (mine()) throw error;
        } finally {
            clearTimeout(silence);
        }
    }

    /** `typed`: from the field, where it goes back to when the server does not take it. */
    async function ask(
        { question, skill, refs = [] }: Pick<AskTurn, "question" | "skill" | "refs">,
        turns: AskTurn[],
        typed: boolean
    ) {
        if (!server || stopped) return;
        const turn: AskTurn = {
            id: `asked-${(count += 1)}`,
            question,
            ...(skill && { skill }),
            ...(refs.length && { refs }),
            steps: [],
            answer: "",
            sources: [],
            state: "running",
        };
        const before = state.turns;
        const picked = state.picked;
        publish({
            turns: [...turns, turn],
            problem: null,
            opening: null,
            ...(typed && { picked: [] }),
        });
        const { sessionId, about } = state;
        const mentions = wireMentions(refs);
        const stream = server.open(`${RUNS}/ask/`, {
            query: question,
            ...(skill && { skill }),
            ...(mentions.length && { mentions }),
            ...scopeOf(about),
            team_id: teamId,
            // Its questions are on the screen, so it goes on however long ago it was. A task has
            // one conversation, which the server finds by the task.
            ...(sessionId
                ? { session_id: sessionId, resume: true }
                : about?.kind !== "task" && { new_conversation: true }),
            locale: locale(),
        });
        // The field's copy on the device stays until now: the app may be closed before that.
        const taken = () => {
            if (!stopped && !state.draft) void keepDraft("");
        };
        try {
            await follow(stream, taken);
            taken();
        } catch (error) {
            onError(error);
            current = null;
            publish({ turns: before, problem: problemOf(error), picked });
            if (typed) write([question, state.draft].filter((text) => text.trim()).join("\n"));
        }
    }

    /** A yes without an answer may have been heard. Only the server knows. */
    async function askWhether(error: unknown) {
        setLast({ state: "lost" });
        const turn = last()!;
        const { sessionId } = state;
        if (!sessionId) return;
        try {
            const now = (await turnsOf(sessionId)).find(({ id }) => id === turn.card?.runId);
            if (last() !== turn || !now) return;
            if (now.state !== "waiting") setLast({ ...now, id: turn.id });
            else setLast({ state: "waiting" }, { problem: problemOf(error) });
        } catch {
            // It stays as it is said: the change may have been made.
        }
    }

    async function turnsOf(id: string): Promise<AskTurn[]> {
        const path = `${RUNS}/sessions/${encodeURIComponent(id)}/`;
        const session = await server!.api.get<unknown>(path, { team_id: teamId });
        return readTurns(isValues(session) ? session.turns : null);
    }

    async function list(words = ""): Promise<AskSession[]> {
        const found = await server!.api.get<unknown>(`${RUNS}/sessions/`, {
            team_id: teamId,
            search: words.trim() || undefined,
        });
        return readSessions(found).sort((a, b) => b.at - a.at);
    }

    /** Whether a task's conversation is pinned is only said by the list of conversations. */
    async function findPin(id: string) {
        try {
            const found = (await list()).find((one) => one.id === id);
            if (found && state.sessionId === id) publish({ pinned: found.pinned });
        } catch (error) {
            onError(error);
        }
    }

    /** Of two with the same token the later one is meant. */
    function pick(ref: AskRef) {
        const others = (state.picked ?? []).filter((one) => tokenOf(one) !== tokenOf(ref));
        publish({ picked: [...others, ref] });
    }

    const turnBy = (id: string) => state.turns.find((turn) => turn.id === id);
    const change = (id: string, how: Partial<AskTurn>) =>
        publish({
            turns: state.turns.map((turn) => (turn.id === id ? { ...turn, ...how } : turn)),
        });
    const changeUndo = (id: string, stepId: number, how: Partial<UndoStep>) =>
        change(id, {
            undo: turnBy(id)?.undo?.map((one) =>
                one.stepId === stepId ? { ...one, ...how } : one
            ),
        });

    return {
        get: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        write,

        /** Yes to AI, and then the question that was held back. Rejects when it was not saved. */
        async allow() {
            if (!server) return;
            await server.api.put("/api/v2/ai-consent/", {
                agreed: true,
                version: AI_CONSENT_VERSION,
            });
            if (state.problem !== "consent") return;
            publish({ problem: null });
            this.send();
        },

        /** Not now. Nothing was sent to an AI, and the question stays in the field. */
        notNow: () => publish({ problem: null }),

        /** Asks what is in the field. */
        send() {
            const question = state.draft.trim();
            const turn = last();
            if (!question || turn?.state === "running" || !server) return;
            if (state.opening?.status === "loading") return;
            // The device keeps the question until the server has it.
            keep();
            publish({ draft: "" });
            // A change that waits is left behind. The server does nothing without a yes.
            const turns = state.turns.map(
                (one): AskTurn => (one.state === "waiting" ? { ...one, state: "undecided" } : one)
            );
            const refs = refsIn(question, state.picked ?? []);
            const skill = wireSkill(question, refs);
            void ask({ question, skill, refs }, turns, true);
        },

        /** Something was chosen from the list over the field. */
        pick,

        /**
         * A new conversation about one thing named in the field, such as a message. Nothing is
         * sent: the person says what they want to know.
         */
        askAbout(ref: AskRef) {
            cut({ state: "stopped" });
            publish(EMPTY);
            pick(ref);
            write(appendRef(state.draft, ref));
        },

        /**
         * The conversation about one task, as it was, or a new one about a thread. Nothing is
         * sent.
         */
        async about(about: AskAbout) {
            if (!server) return;
            const now = state.about;
            // Already there, such as when the person comes back to it.
            if (now && JSON.stringify(now) === JSON.stringify(about)) return;
            cut({ state: "stopped" });
            publish({ ...EMPTY, about, picked: [] });
            if (about.kind !== "task") return;
            const id = `task:${about.taskId}`;
            publish({ opening: { id, status: "loading" } });
            const isWanted = () => state.opening?.id === id;
            try {
                const found = await server.api.get<unknown>(`${RUNS}/task-session/`, {
                    team_id: teamId,
                    task_id: String(about.taskId),
                });
                if (!isWanted()) return;
                const { agent_session_id: session, turns } = (found ?? {}) as {
                    agent_session_id?: unknown;
                    turns?: unknown;
                };
                publish({
                    opening: null,
                    ...(typeof session === "string" && {
                        sessionId: session,
                        turns: readTurns(turns),
                    }),
                });
                if (typeof session === "string") void findPin(session);
            } catch (error) {
                onError(error);
                // The question can be asked all the same: the server knows the task's conversation.
                if (isWanted()) publish({ opening: null });
            }
        },

        /** Asks the last question again. What was already answered of it stays. */
        again() {
            const turn = last();
            if (!turn || !isOver(turn)) return;
            // A yes may have been heard, also when nothing was answered to it.
            const keeps = turn.answer || turn.decision || turn.state === "done";
            void ask(turn, keeps ? state.turns : state.turns.slice(0, -1), false);
        },

        stop: () => cut({ state: "stopped" }),

        /** Yes or no to the change that waits. */
        async decide(decision: "approve" | "reject") {
            const turn = last();
            if (turn?.state !== "waiting" || !turn.card || !server) return;
            setLast({ state: "running", decision }, { problem: null });
            const stream = server.open(`${RUNS}/decide/`, {
                run_id: turn.card.runId,
                approval_token: turn.card.token,
                decision,
            });
            try {
                await follow(stream, () => {});
            } catch (error) {
                onError(error);
                current = null;
                const { status } = error instanceof ApiError ? error : {};
                if (status === 410) setLast({ state: "expired" });
                else if (status === 409) setLast({ state: "settled" });
                // Safe to say again: the server takes one answer for one card.
                else if (decision === "reject" || wasRefused(error)) {
                    setLast({ state: "waiting" }, { problem: problemOf(error) });
                } else await askWhether(error);
            }
        },

        /** Whether the change that waits here was allowed or refused somewhere else. */
        async check() {
            const turn = last();
            const { sessionId } = state;
            if (turn?.state !== "waiting" || !sessionId || !server) return;
            try {
                const rows = await turnsOf(sessionId);
                const now = rows.find(({ id }) => id === turn.card?.runId);
                if (last() !== turn || now?.state === "waiting") return;
                // Not told while the answer to it is still being written.
                if (!now) setLast({ state: "settled" });
                else setLast({ ...now, id: turn.id });
            } catch (error) {
                onError(error);
            }
        },

        /** Leaves this conversation. The server keeps it. */
        startNew() {
            cut({ state: "stopped" });
            publish(EMPTY);
        },

        /** Goes on with an earlier conversation. `pinned`: null when it is not known. */
        async open(id: string, pinned: boolean | null = false) {
            if (!server) return;
            cut({ state: "stopped" });
            publish({ ...EMPTY, opening: { id, status: "loading" } });
            const isWanted = () => state.opening?.id === id;
            try {
                const turns = await turnsOf(id);
                if (!isWanted()) return;
                if (turns.length) {
                    publish({ turns, sessionId: id, opening: null, pinned: pinned ?? false });
                    if (pinned === null) void findPin(id);
                } else publish({ opening: { id, status: "unanswered" } });
            } catch (error) {
                // Something in between can answer "not found" too, and that says nothing.
                const gone =
                    error instanceof ApiError && error.kind === "not-found" && error.fromApi;
                if (!gone) onError(error);
                if (isWanted()) publish({ opening: { id, status: gone ? "gone" : "failed" } });
            }
        },

        /** Earlier conversations, the newest first. With words: those with a question like it. */
        async sessions(words = ""): Promise<AskSession[]> {
            return server ? list(words) : [];
        },

        /** Keeps a conversation at the top of the earlier ones, or lets it go. */
        async pin(id: string, pinned: boolean): Promise<boolean> {
            if (!server) return false;
            const before = state.pinned;
            if (state.sessionId === id) publish({ pinned });
            const path = `${RUNS}/sessions/${encodeURIComponent(id)}/pin/`;
            try {
                await (pinned ? server.api.post(path, {}) : server.api.delete(path));
                return true;
            } catch (error) {
                onError(error);
                if (state.sessionId === id) publish({ pinned: before });
                return false;
            }
        },

        /** Good answer or needs work. Said again, it is taken back. False: it was not saved. */
        async rate(id: string, rating: 1 | -1): Promise<boolean> {
            const turn = turnBy(id);
            if (!turn?.runId || !server) return false;
            const before = turn.rating;
            const next = before === rating ? undefined : rating;
            change(id, { rating: next });
            try {
                const path = `${RUNS}/runs/${encodeURIComponent(turn.runId)}/feedback/`;
                await server.api.post(path, { rating: next ?? 0, comment: "" });
                return true;
            } catch (error) {
                onError(error);
                if (turnBy(id)?.rating === next) change(id, { rating: before });
                return false;
            }
        },

        /** Takes back one change that Genos made. */
        async undo(id: string, stepId: number): Promise<UndoStep | null> {
            const turn = turnBy(id);
            const step = turn?.undo?.find((one) => one.stepId === stepId);
            // A change that was allowed belongs to the answer that asked for it.
            const runId = turn?.card?.runId ?? turn?.runId;
            if (!step || !runId || !server || step.state === "undoing") return null;
            changeUndo(id, stepId, { state: "undoing", why: undefined });
            try {
                const path = `${RUNS}/runs/${encodeURIComponent(runId)}/steps/${stepId}/undo/`;
                changeUndo(id, stepId, undone(await server.api.post(path, {})));
            } catch (error) {
                onError(error);
                changeUndo(id, stepId, notUndone(error));
            }
            return turnBy(id)?.undo?.find((one) => one.stepId === stepId) ?? null;
        },

        /** Saves an answer in My Notes. "limit": the plan has no room for another note. */
        async saveAsNote(id: string, words: NoteWords): Promise<"saved" | "limit" | "failed"> {
            const turn = turnBy(id);
            if (!turn || !server || turn.saving || turn.noteId) return "failed";
            const key = turn.noteKey ?? newId();
            change(id, { saving: true, noteKey: key });
            try {
                const title = answerTitle(turn.question, words.fallback);
                const who = { teamId, userId: words.userId };
                const body = noteBlocks(turn, words);
                const noteId = await saveNote(server.api, who, { key, title, body });
                change(id, { saving: false, noteId });
                return "saved";
            } catch (error) {
                onError(error);
                change(id, { saving: false });
                return error instanceof ApiError && error.limitReached ? "limit" : "failed";
            }
        },

        /** The skills this person can run here. Metadata only. */
        async skills(): Promise<AskSkill[]> {
            if (!server) return [];
            const found = await server.api.get<unknown>("/api/v2/skills/", {
                team_id: teamId,
                tab: "runnable",
            });
            const rows = isValues(found) && Array.isArray(found.skills) ? found.skills : [];
            return rows.flatMap((row: unknown): AskSkill[] => {
                if (!isValues(row) || typeof row.id !== "string" || typeof row.slug !== "string") {
                    return [];
                }
                const title = typeof row.title === "string" ? row.title : "";
                return [{ id: row.id, name: row.slug, title }];
            });
        },

        /** Signed out, or another account: nothing goes on. */
        end() {
            cut({ state: "stopped" });
            keep();
            stopped = true;
            clearTimeout(drawing);
        },
    };
}

export type Ask = ReturnType<typeof createAsk>;
