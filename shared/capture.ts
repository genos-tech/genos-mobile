/**
 * Quick capture: a few words become a to-do, a task or a note. The text is on the device before
 * anything is sent, and leaves it only when the server has it.
 *
 * The server takes no id of ours for these, so sending twice would make two. Therefore: nothing
 * is sent before the server was reached, a try is written down before it is made, and after a
 * lost answer the server is asked for the item before anything is sent again.
 */
import { ApiError } from "./api";
import { type CaptureServer, SETTLED_MS, titleOf } from "./capture-server";
import type { Person } from "./mentions";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export const CAPTURE_KINDS = ["todo", "task", "note"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export interface CaptureProject {
    id: number;
    name: string;
    /** Only when it belongs to another team. */
    teamId?: string;
}

/** What is in the sheet. Kept on the device while it is written. */
export interface CaptureDraft {
    kind: CaptureKind;
    text: string;
    /** The to-do's day, such as "2026-03-04". Null for the day on which it is saved. */
    day: string | null;
    remindAt: number | null;
    /** Null for the one used last. */
    project: CaptureProject | null;
    person: Person | null;
    due: string | null;
}

/** What the person has saved and the server does not have yet, as far as is known. */
export interface Captured extends CaptureDraft {
    id: string;
    createdAt: number;
    /** When it was sent last with no clear answer: it may be there. */
    triedAt: number | null;
    /** How often the server answered and did not take it. */
    refusals: number;
    /** It is not sent any more until the person says so. */
    stopped: null | "refused" | "unsure";
    /** It is saved, and only its reminder is missing. */
    savedAs?: string;
}

export interface CaptureStore {
    captureDraft(): Promise<CaptureDraft | null>;
    setCaptureDraft(draft: CaptureDraft | null): Promise<void>;
    captured(): Promise<Captured[]>;
    putCaptured(item: Captured): Promise<void>;
    removeCaptured(id: string): Promise<void>;
    /** In one step, so the text is always in exactly one place. */
    moveCapture(change: {
        draft: CaptureDraft | null;
        put?: Captured;
        remove?: string;
    }): Promise<void>;
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** What is told after saving, for a few seconds. */
export interface CaptureNotice {
    kind: "saved" | "kept" | "undoing" | "not-undone";
    item: Captured;
    canUndo: boolean;
}

export interface CaptureState {
    draft: CaptureDraft;
    /** Saved by the person, oldest first, without those whose reminder only is missing. */
    items: Captured[];
    notice: CaptureNotice | null;
    projects: CaptureProject[];
    /** Where a task goes: the chosen one, else the one used last. */
    project: CaptureProject | null;
}

/**
 * "failed": the server had a problem. "refused": it said no. "limit": the plan has no room for
 * more. With these three the text is in the draft again.
 */
export type CaptureOutcome = "saved" | "kept" | "failed" | "refused" | "limit";

export interface CaptureOptions {
    store: CaptureStore;
    /** Null in a build with no servers. */
    server: CaptureServer | null;
    me: Person;
    newId: () => string;
    /** The person's own day, such as "2026-03-04". */
    today: () => string;
    /** How long a notice stays, in milliseconds. */
    noticeMs?: () => number;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const PROJECTS = "capture.projects";
const LAST_PROJECT = "capture.project";
const SAVED = "capture.saved";
/** Enough for every capture of the time in which a lost answer is looked for. */
const SAVED_KEPT = 50;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
/** After this the person need not wait: the text is safe, and sending goes on. */
const WAIT_MS = 8_000;
const MOST_REFUSALS = 5;
/** A phone notices late that its connection is gone, so an older answer proves nothing. */
const REACHED_MS = 10_000;
/** A reminder whose time passed while there was no network comes as soon as possible. */
const SOONEST_REMINDER_MS = 60_000;

/** The server gave up on these, so nothing comes after them. A proxy says 502 or 504 earlier. */
const FINISHED = [500, 503];

const kindOf = (error: unknown) => (error instanceof ApiError ? error : null);

/** Whether the request certainly made nothing. */
function madeNothing(error: ApiError): boolean {
    if (error.unsent || error.status === 429) return true;
    return !["offline", "server"].includes(error.kind);
}

function parse<T>(text: string | null, fallback: T): T {
    try {
        return text ? (JSON.parse(text) as T) : fallback;
    } catch {
        return fallback;
    }
}

type Step =
    | "saved"
    /** Not on the server, for certain. */
    | "failed"
    | "refused"
    | "limit"
    /** Not known, or not reached: the device tries again. */
    | "later";

export function createCapture(options: CaptureOptions) {
    const { store, server, me, newId, today, now = Date.now, onError = () => {} } = options;
    const { noticeMs = () => 4_000 } = options;
    const empty = (): CaptureDraft => ({
        kind: "todo",
        text: "",
        day: null,
        remindAt: null,
        project: null,
        person: me,
        due: null,
    });
    const listeners = new Set<() => void>();
    let state: CaptureState = {
        draft: empty(),
        items: [],
        notice: null,
        projects: [],
        project: null,
    };
    let all: Captured[] = [];
    /** Being sent at this moment. */
    const active = new Map<string, Promise<Step>>();
    /** On their way back into the sheet: not to be sent any more. */
    const taken = new Set<string>();
    /** What this phone saved, as "todo:12", the newest last. */
    let saved: string[] = [];
    /** The server's id of what was saved since the app started, by our own. */
    const made = new Map<string, string>();
    let lastProject: number | null = null;
    /** When the server answered last, over the connection there is now. */
    let reachedAt: number | null = null;
    let stopped = false;
    let flushing: Promise<void> | null = null;
    let retry: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let noticeEnds: number | undefined;
    /** Writes of the draft happen one after the other, and only the newest text is written. */
    let writing: Promise<void> | null = null;
    let written: CaptureDraft | null = null;

    function publish(change: Partial<CaptureState> = {}) {
        const next = { ...state, ...change };
        const { draft, projects } = next;
        const last = projects.find(({ id }) => id === lastProject);
        // The one that is shown stays, also when the server's list has another order by now.
        const same = projects.find(({ id }) => id === state.project?.id);
        const project = draft.project ?? last ?? same ?? projects[0] ?? null;
        state = { ...next, project, items: all.filter((item) => !item.savedAs) };
        listeners.forEach((listener) => listener());
    }

    function tell(notice: CaptureNotice | null) {
        clearTimeout(noticeEnds);
        publish({ notice });
        if (notice) noticeEnds = setTimeout(() => publish({ notice: null }), noticeMs());
    }

    function writeDraft(): Promise<void> {
        writing ??= (async () => {
            while (written !== state.draft) {
                const draft = state.draft;
                await store.setCaptureDraft(draft.text.trim() ? draft : null);
                written = draft;
            }
        })().finally(() => {
            writing = null;
        });
        return writing;
    }

    async function put(item: Captured) {
        await store.putCaptured(item);
        all = all.map((one) => (one.id === item.id ? item : one));
        publish();
    }

    async function remove(id: string) {
        await store.removeCaptured(id);
        all = all.filter((one) => one.id !== id);
        publish();
    }

    const itemOf = (id: string) => all.find((item) => item.id === id);

    async function remember(item: Captured, serverId: string) {
        made.set(item.id, serverId);
        saved = [...saved, `${item.kind}:${serverId}`].slice(-SAVED_KEPT);
        await store.setMark(SAVED, JSON.stringify(saved)).catch(onError);
    }

    /** The server has it. */
    async function done(from: CaptureServer, item: Captured, serverId: string): Promise<Step> {
        const next = { ...item, savedAs: serverId, triedAt: null };
        const reminds = item.kind === "todo" && item.remindAt !== null && serverId !== "";
        // Off the list first: were that to fail, it must still be found on the server.
        await (reminds ? put(next) : remove(item.id));
        await remember(item, serverId);
        if (reminds) await setReminder(from, next);
        return "saved";
    }

    async function setReminder(from: CaptureServer, item: Captured): Promise<Step> {
        try {
            const at = Math.max(item.remindAt ?? 0, now() + SOONEST_REMINDER_MS);
            await from.remind(item.savedAs!, at);
        } catch (error) {
            onError(error);
            // The to-do is done or deleted meanwhile: then there is nothing to remind of.
            const problem = kindOf(error);
            if (problem?.kind !== "rejected" && !problem?.fromApi) return "later";
        }
        await remove(item.id);
        return "saved";
    }

    /** Asks the server for it after a lost answer. */
    async function look(from: CaptureServer, item: Captured, finished: boolean): Promise<Step> {
        let found: Awaited<ReturnType<CaptureServer["find"]>>;
        try {
            found = await from.find(item, saved);
        } catch (error) {
            onError(error);
            const problem = kindOf(error);
            if (!problem || !madeNothing(problem) || problem.kind === "signed-out") return "later";
            // Such as a project the person has left: nobody can tell any more whether it is there.
            const refusals = item.refusals + 1;
            const over = refusals >= MOST_REFUSALS;
            await put({ ...item, refusals, stopped: over ? "unsure" : null });
            return "later";
        }
        if (found === "unclear") {
            await put({ ...item, stopped: "unsure" });
            return "later";
        }
        if (found !== "none") return done(from, item, found.id);
        if (!finished && now() - (item.triedAt ?? 0) < SETTLED_MS) return "later";
        return refused(item, "failed");
    }

    async function refused(
        item: Captured,
        step: "failed" | "refused" | "limit",
        final = step !== "failed"
    ) {
        const refusals = item.refusals + 1;
        const over = final || refusals >= MOST_REFUSALS;
        await put({ ...item, triedAt: null, refusals, stopped: over ? "refused" : null });
        return step;
    }

    async function send(from: CaptureServer, item: Captured): Promise<Step> {
        if (item.savedAs) return setReminder(from, item);
        if (item.triedAt !== null) {
            const step = await look(from, item, false);
            const next = itemOf(item.id);
            if (step !== "failed" || !next || next.stopped) return step;
            item = next;
        } else if (reachedAt === null || now() - reachedAt > REACHED_MS) {
            // A question first: without a network this fails, and surely nothing was sent.
            try {
                await from.reach();
                reachedAt = now();
            } catch (error) {
                onError(error);
                return "later";
            }
        }
        const tried = { ...item, triedAt: now() };
        await put(tried);
        let serverId: string;
        try {
            serverId = await from.create(tried);
            reachedAt = now();
        } catch (error) {
            onError(error);
            reachedAt = null;
            const problem = kindOf(error);
            if (problem && madeNothing(problem)) {
                if (problem.unsent || problem.kind === "signed-out") {
                    await put({ ...tried, triedAt: null });
                    return "later";
                }
                if (problem.limitReached) return refused(tried, "limit");
                if (problem.kind === "server") return refused(tried, "failed");
                // Something between the app and the server can also answer 403 and 404.
                return refused(tried, "refused", problem.kind === "rejected" || problem.fromApi);
            }
            const ended = { ...tried, triedAt: now() };
            await put(ended);
            return look(from, ended, FINISHED.includes(problem?.status ?? 0));
        }
        return done(from, tried, serverId);
    }

    function attempt(from: CaptureServer, id: string): Promise<Step> {
        const current = active.get(id);
        if (current) return current;
        const item = itemOf(id);
        if (!item) return Promise.resolve("saved");
        if (taken.has(id)) return Promise.resolve("later");
        const run = send(from, item)
            .catch((error: unknown): Step => {
                // The device could not write: what is in its memory may be behind.
                onError(error);
                return "later";
            })
            .finally(() => active.delete(id));
        active.set(id, run);
        return run;
    }

    /** Two with the same title at once: a lost answer could not tell which one is there. */
    const waitsForTwin = (item: Captured) =>
        !item.savedAs &&
        all.some(
            (other) =>
                other.id !== item.id &&
                other.kind === item.kind &&
                !other.savedAs &&
                !other.stopped &&
                (active.has(other.id) || other.triedAt !== null) &&
                titleOf(other.text) === titleOf(item.text)
        );

    async function sendWaiting(from: CaptureServer) {
        const tried = new Set<string>();
        for (;;) {
            const next = all.find(
                (item) =>
                    !item.stopped &&
                    !taken.has(item.id) &&
                    !tried.has(item.id) &&
                    !active.has(item.id) &&
                    !waitsForTwin(item)
            );
            if (!next || stopped) break;
            tried.add(next.id);
            const step = await attempt(from, next.id);
            if (step === "saved" && state.notice?.item.id === next.id) told(next, "saved");
        }
        if (all.some((item) => !item.stopped)) later();
        else pause = FIRST_PAUSE_MS;
    }

    function later() {
        if (retry !== undefined || stopped) return;
        retry = setTimeout(() => {
            retry = undefined;
            void flush();
        }, pause);
        pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    }

    function flush(): Promise<void> {
        if (!server || stopped) return Promise.resolve();
        flushing ??= sendWaiting(server)
            .catch(onError)
            .finally(() => {
                flushing = null;
            });
        return flushing;
    }

    function told(item: Captured, kind: "saved" | "kept") {
        // The server deletes a task for good, and others may have seen it already.
        const canUndo =
            kind === "kept"
                ? itemOf(item.id)?.triedAt === null && !active.has(item.id)
                : item.kind !== "task" && !!made.get(item.id);
        tell({ kind, item, canUndo });
    }

    /** Its text comes before what was typed in the sheet since. */
    function asDraft(item: Captured): CaptureDraft {
        const { kind, day, remindAt, project, person, due } = item;
        const text = [item.text, state.draft.text].filter((part) => part.trim()).join("\n");
        return { kind, text, day, remindAt, project, person, due };
    }

    /** The text is in the sheet again, and nowhere else on the device. */
    async function takeBack(item: Captured) {
        const before = state.draft;
        const draft = asDraft(item);
        taken.add(item.id);
        // In the sheet at once: what is typed from now on comes after it.
        publish({ draft });
        try {
            await writing?.catch(onError);
            await store.moveCapture({ draft, remove: item.id });
        } catch (error) {
            if (state.draft === draft) publish({ draft: before });
            throw error;
        } finally {
            taken.delete(item.id);
        }
        written = draft;
        all = all.filter((one) => one.id !== item.id);
        publish();
        // Typed meanwhile.
        void writeDraft().catch(onError);
    }

    /** A day or a time that passed while the text lay there is not what the person wants now. */
    function upToDate(draft: CaptureDraft): CaptureDraft {
        const past = (day: string | null) => day !== null && day < today();
        return {
            ...draft,
            day: past(draft.day) ? null : draft.day,
            due: past(draft.due) ? null : draft.due,
            remindAt: draft.remindAt !== null && draft.remindAt <= now() ? null : draft.remindAt,
        };
    }

    /** Whether it is gone from the server. Rejects when nobody can tell. */
    async function takeOff(from: CaptureServer, item: Captured, id: string): Promise<boolean> {
        try {
            await from.remove(item.kind, id);
            return true;
        } catch (error) {
            onError(error);
            const problem = kindOf(error);
            if (problem?.kind === "not-found") return true;
            if (problem && madeNothing(problem)) return false;
            // The answer was lost, not always the request.
            return !(await from.has(item, id));
        }
    }

    return {
        me,
        get: (): CaptureState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** The device's copy, before anything else happens. */
        async open() {
            const [draft, items, ids, projects, last] = await Promise.all([
                store.captureDraft(),
                store.captured(),
                store.mark(SAVED),
                store.mark(PROJECTS),
                store.mark(LAST_PROJECT),
            ]);
            all = items;
            saved = parse(ids, []);
            lastProject = Number(last) || null;
            const kept = upToDate({ ...empty(), ...draft });
            written = kept;
            publish({ draft: kept, projects: parse(projects, []) });
        },

        /** The sheet opens. What was chosen there without a text is forgotten. */
        begin() {
            publish({ draft: state.draft.text.trim() ? upToDate(state.draft) : empty() });
        },

        /** Every change of the sheet. Rejects when the device could not keep it. */
        change(fields: Partial<CaptureDraft>): Promise<void> {
            publish({ draft: { ...state.draft, ...fields } });
            return writeDraft();
        },

        /**
         * Rejects only when the device could not keep it; then the text is still in the draft.
         * `isOpen` says whether the person still sees the sheet: only then is a text that was
         * not saved given back to it.
         */
        async save(isOpen: () => boolean): Promise<CaptureOutcome> {
            const { draft, project } = state;
            const item: Captured = {
                ...draft,
                day: draft.day && draft.day > today() ? draft.day : today(),
                project: draft.kind === "task" ? project : draft.project,
                id: newId(),
                createdAt: now(),
                triedAt: null,
                refusals: 0,
                stopped: null,
            };
            await writing?.catch(onError);
            const next = empty();
            await store.moveCapture({ draft: null, put: item });
            written = next;
            all = [...all, item];
            // Typed while it was being kept: that stays.
            publish(state.draft === draft ? { draft: next } : {});
            if (item.kind === "task" && item.project) {
                lastProject = item.project.id;
                void store.setMark(LAST_PROJECT, String(lastProject)).catch(onError);
            }
            if (!server || waitsForTwin(item)) {
                told(item, "kept");
                void flush();
                return "kept";
            }
            let timer: number | undefined;
            const enough = new Promise<"enough">((resolve) => {
                timer = setTimeout(() => resolve("enough"), WAIT_MS);
            });
            const sending = attempt(server, item.id);
            const step = await Promise.race([sending, enough]);
            clearTimeout(timer);
            if (step === "enough") {
                told(item, "kept");
                void sending.then((late) => {
                    if (late === "saved" && state.notice?.item.id === item.id) told(item, "saved");
                    else void flush();
                });
                return "kept";
            }
            if (step === "saved") {
                told(item, "saved");
                if (itemOf(item.id)) later();
                return "saved";
            }
            const left = itemOf(item.id);
            if (step !== "later" && left && isOpen()) {
                const back = takeBack(left).then(
                    () => true,
                    (error: unknown) => void onError(error)
                );
                // Otherwise it is still in the list, and is sent from there.
                if (await back) return step;
            }
            // One that is not sent any more is shown as such, where the person can decide.
            if (!left?.stopped) told(item, "kept");
            later();
            return "kept";
        },

        /** Whether the text is in the draft again. */
        async undo(): Promise<boolean> {
            const { notice } = state;
            if (!notice?.canUndo) return false;
            const { item } = notice;
            const id = made.get(item.id);
            clearTimeout(noticeEnds);
            publish({ notice: { kind: "undoing", item, canUndo: false } });
            const over = () => {
                if (state.notice?.kind === "undoing") tell(null);
            };
            try {
                if (notice.kind === "kept") {
                    const left = itemOf(item.id);
                    if (!left || left.triedAt !== null || active.has(item.id)) {
                        throw new Error("on its way by now");
                    }
                    await takeBack(item);
                    over();
                    return true;
                }
                if (!server || !id || !(await takeOff(server, item, id))) {
                    throw new Error("still there");
                }
                await takeBack(item).catch((error: unknown) => {
                    onError(error);
                    // It is nowhere else any more, so at least the sheet has it.
                    publish({ draft: asDraft(item) });
                });
                over();
                return true;
            } catch (error) {
                onError(error);
                tell({ kind: "not-undone", item, canUndo: false });
                return false;
            }
        },

        /** For one that is not sent any more: once more, although it may be there already. */
        async retry(id: string) {
            const item = itemOf(id);
            if (!item) return;
            await put({ ...item, stopped: null, triedAt: null, refusals: 0 });
            await flush();
        },

        /** For one that is not sent any more: to change it. */
        async edit(id: string) {
            const item = itemOf(id);
            if (item?.stopped) await takeBack(item);
        },

        discard: (id: string) => remove(id),

        async refreshProjects() {
            if (!server) return;
            try {
                const projects = await server.projects();
                reachedAt = now();
                publish({ projects });
                await store.setMark(PROJECTS, JSON.stringify(projects));
            } catch (error) {
                onError(error);
            }
        },

        /** Who a task can be given to. Without an answer only the person themselves. */
        async people(): Promise<Person[]> {
            const { project } = state;
            const found = project
                ? await server?.people(project.id).catch((error: unknown) => void onError(error))
                : null;
            return [me, ...(found ?? []).filter(({ userId }) => userId !== me.userId)];
        },

        flush,

        onConnected() {
            clearTimeout(retry);
            retry = undefined;
            pause = FIRST_PAUSE_MS;
            return flush();
        },

        onDropped() {
            reachedAt = null;
        },

        stop() {
            stopped = true;
            clearTimeout(retry);
            clearTimeout(noticeEnds);
        },
    };
}

export type Capture = ReturnType<typeof createCapture>;
