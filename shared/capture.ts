/**
 * Quick capture: a few words become a to-do, a task or a note. The text is on the device before
 * anything is sent, and leaves it only when the server has it.
 *
 * Each one goes with an id of our own, and the server keeps one item for one id, so a try with
 * no clear answer is simply made again. Undo must not take back a text that may be on the server:
 * nothing is sent before the server was reached, and a try is written down before it is made.
 */
import { type NoRoom, noRoomOf } from "./no-room";
import { ApiError } from "./api";
import type { CaptureServer } from "./capture-server";
import type { Person } from "./mentions";
import type { Attachment } from "./messages";
import type { Project } from "./projects";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export const CAPTURE_KINDS = ["todo", "task", "note"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export type CaptureProject = Project;

/** The message that a text was taken from. A link to it is saved with the text. */
export interface CaptureSource {
    /** The website's address of the message. */
    href: string;
    /** Where it is, such as "From DM", in the person's own language. */
    from: string;
}

/** The thread a task is made from. The server keeps one task for one thread. */
export interface CaptureThread {
    kind: number;
    chatId: string;
    rootId: string;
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
    /** The to-do's tag. Only a to-do has one. */
    tagId?: number | null;
    source?: CaptureSource | null;
    /** Only a task is tied to it. */
    thread?: CaptureThread;
    /** Pictures and files that go with it, each a copy of our own. Only a task has them. */
    files?: Attachment[];
    /** Its words came from somewhere else: they are never joined with what someone typed. */
    apart?: boolean;
    /** What was half written before a message was taken. It comes back after that. */
    aside?: CaptureDraft | null;
    /** A message was taken, and the person did nothing with it yet. */
    untouched?: boolean;
}

/** What the person has saved and the server does not have yet, as far as is known. */
export interface Captured extends Omit<CaptureDraft, "aside" | "untouched"> {
    /** Made here, and sent with it: the same for every try. */
    id: string;
    createdAt: number;
    /** When it was sent last with no clear answer: it may be there. */
    triedAt: number | null;
    /** How often the server answered and did not take it. */
    refusals: number;
    /** It is not sent any more until the person says so. */
    stopped: null | "refused";
    /** It is saved, and only its reminder or some of its files are missing. */
    savedAs?: string;
}

/** What quick capture keeps in the folder for files on their way. */
export async function captureFiles(
    store: Pick<CaptureStore, "captureDraft" | "captured">
): Promise<string[]> {
    // The draft before and after: a file can go from there into an item and back meanwhile.
    const before = await store.captureDraft();
    const items: CaptureDraft[] = await store.captured();
    const after = await store.captureDraft();
    const all = [...items];
    for (const draft of [before, after]) {
        // Each can have another one waiting behind it.
        for (let one = draft; one; one = one.aside ?? null) all.push(one);
    }
    return [...new Set(all.flatMap(({ files }) => files ?? []).map(({ id }) => id))];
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
    /** Saved by the person, oldest first, without those the server has already. */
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
    /** The last project a person chose or opened, on this device. */
    lastProject?: { get(): number | null; set(id: number): void };
    /** Puts one file on a task that is on the server. Rejects as every request does. */
    attach?: (taskId: string, file: Attachment) => Promise<void>;
    /** The task is saved, and the server did not take so many of its files. */
    /** `room` when the server had none for one of them. */
    onFilesMissed?: (item: Captured, missed: number, room: NoRoom | null) => void;
    /** Some files are not needed here any more. */
    onFilesDone?: () => void;
    /** The server has it, by this id. */
    onSaved?: (item: Captured, serverId: string) => void;
    /** It is in the sheet again or thrown away, and not on the server any more. */
    onTaken?: (item: Captured) => void;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const PROJECTS = "capture.projects";
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
/** After this the person need not wait: the text is safe, and sending goes on. */
const WAIT_MS = 8_000;
const MOST_REFUSALS = 5;
/** A phone notices late that its connection is gone, so an older answer proves nothing. */
const REACHED_MS = 10_000;
/** A reminder whose time passed while there was no network comes as soon as possible. */
const SOONEST_REMINDER_MS = 60_000;

/** With these the server gave up. A proxy says 502 or 504 while it may still be at work. */
const FINISHED = [500, 503];

const kindOf = (error: unknown) => (error instanceof ApiError ? error : null);

/** The server made it, and it was deleted or closed to this person since. */
const GONE = "correlation_item_unavailable";

/** Whether the request certainly made nothing. */
function madeNothing(error: ApiError): boolean {
    if (error.unsent || error.status === 429) return true;
    return !["offline", "server"].includes(error.kind);
}

/**
 * genos-api's own no. It looks for an item of this id before it refuses, so there is none. An
 * answer of something in between says nothing about what an earlier try did.
 */
function isOwnNo(error: ApiError): boolean {
    return error.limitReached || error.kind === "rejected" || error.fromApi;
}

/** Without a device to keep it: only as long as this one lasts. */
function inMemory(): NonNullable<CaptureOptions["lastProject"]> {
    let last: number | null = null;
    return { get: () => last, set: (id) => void (last = id) };
}

function parse<T>(text: string | null, fallback: T): T {
    try {
        return text ? (JSON.parse(text) as T) : fallback;
    } catch {
        return fallback;
    }
}

/** The draft, or what waits behind it. Null when there is nothing in it at all. */
function worthKeeping(draft: CaptureDraft): CaptureDraft | null {
    return draft.text.trim() || draft.files?.length ? draft : (draft.aside ?? null);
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
    const { noticeMs = () => 4_000, onSaved = () => {}, onTaken = () => {} } = options;
    const { lastProject = inMemory(), attach, onFilesMissed = () => {} } = options;
    const { onFilesDone = () => {} } = options;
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
    /** The server's id of what was saved since the app started, by our own. */
    const made = new Map<string, string>();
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
        const recent = lastProject.get();
        const last = projects.find(({ id }) => id === recent);
        // The one that is shown stays, also when the server's list has another order by now.
        const same = projects.find(({ id }) => id === state.project?.id);
        // The list knows more of it than the chat a message came from.
        const chosen = projects.find(({ id }) => id === draft.project?.id) ?? draft.project;
        const project = chosen ?? last ?? same ?? projects[0] ?? null;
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
                await store.setCaptureDraft(worthKeeping(draft));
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

    /** The server has it. */
    async function done(from: CaptureServer, item: Captured, serverId: string): Promise<Step> {
        const next = { ...item, savedAs: serverId, triedAt: null };
        const reminds = item.kind === "todo" && item.remindAt !== null && serverId !== "";
        const brings = item.kind === "task" && !!item.files?.length && serverId !== "";
        // Were this to fail, it is sent again, and the answer is the same item.
        await (reminds || brings ? put(next) : remove(item.id));
        made.set(item.id, serverId);
        if (serverId) onSaved(item, serverId);
        // Its files follow by themselves: nobody waits for them to see that the task is there.
        if (reminds) await setReminder(from, next);
        return "saved";
    }

    /** What is still missing on one that the server has. */
    const finish = (from: CaptureServer, item: Captured): Promise<Step> =>
        item.kind === "task" ? sendFiles(item) : setReminder(from, item);

    async function sendFiles(item: Captured): Promise<Step> {
        let left = item.files ?? [];
        let missed = 0;
        let room: NoRoom | null = null;
        const say = () => {
            if (missed) onFilesMissed(item, missed, room);
        };
        for (const file of left) {
            try {
                if (!attach) throw new Error("no way to send a file");
                await attach(item.savedAs!, file);
            } catch (error) {
                onError(error);
                const problem = kindOf(error);
                const passes =
                    problem &&
                    (["offline", "server", "signed-out"].includes(problem.kind) ||
                        [401, 408, 429].includes(problem.status ?? 0));
                if (passes) {
                    say();
                    return "later";
                }
                missed += 1;
                room = noRoomOf(error) ?? room;
            }
            left = left.filter((one) => one !== file);
            await put({ ...item, files: left });
        }
        await remove(item.id);
        onFilesDone();
        say();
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
        if (item.savedAs) return finish(from, item);
        /** A try with no clear answer was made, so it may be on the server. */
        let mayBeThere = item.triedAt !== null;
        if (!mayBeThere && (reachedAt === null || now() - reachedAt > REACHED_MS)) {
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
        // Only when no answer was ever lost: after one, the server's trouble says nothing of it.
        let gaveUp = !mayBeThere;
        // After a lost answer once more at once: most of the time the network is back by then.
        for (let tries = 0; tries < 2; tries += 1) {
            let serverId: string;
            try {
                serverId = await from.create(tried);
            } catch (error) {
                onError(error);
                reachedAt = null;
                const problem = kindOf(error);
                if (problem?.code === GONE) {
                    // It was saved. Sent under another id it would be made a second time.
                    await remove(item.id);
                    return "saved";
                }
                if (problem && madeNothing(problem)) {
                    const notSent = problem.unsent || problem.kind === "signed-out";
                    if (mayBeThere && !isOwnNo(problem)) return "later";
                    if (notSent) {
                        await put({ ...tried, triedAt: null });
                        return "later";
                    }
                    if (problem.limitReached) return refused(tried, "limit");
                    if (problem.kind === "server") return refused(tried, "failed");
                    // Something between the app and the server can also answer 403 and 404.
                    return refused(tried, "refused", isOwnNo(problem));
                }
                mayBeThere = true;
                gaveUp &&= FINISHED.includes(problem?.status ?? 0);
                continue;
            }
            reachedAt = now();
            return done(from, tried, serverId);
        }
        return gaveUp ? refused(tried, "failed") : "later";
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

    async function sendWaiting(from: CaptureServer) {
        const tried = new Set<string>();
        for (;;) {
            const next = all.find(
                (item) => !item.stopped && !tried.has(item.id) && !active.has(item.id)
            );
            if (!next || stopped) break;
            tried.add(next.id);
            const step = await attempt(from, next.id);
            if (step === "saved" && state.notice?.item.id === next.id) told(next, "saved");
            // The task is there. Now its files, in the same go.
            if (step === "saved" && itemOf(next.id)?.files?.length) tried.delete(next.id);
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
        const { kind, day, remindAt, project, person, due, source, thread, apart, files } = item;
        const { tagId } = item;
        const own = { kind, day, remindAt, project, person, due, ...(tagId && { tagId }) };
        const { draft } = state;
        // A link belongs to one text only, so these do not become one.
        if (source || draft.source || apart || draft.apart) {
            return {
                ...own,
                text: item.text,
                source,
                ...(thread && { thread }),
                ...(files && { files }),
                apart,
                aside: worthKeeping(draft),
            };
        }
        const text = [item.text, draft.text].filter((part) => part.trim()).join("\n");
        return { ...own, text, aside: draft.aside };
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
        onTaken(item);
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

    /** Without a message that the person did nothing with: that is still in its chat. */
    function left(draft: CaptureDraft): CaptureDraft {
        const over =
            draft.untouched ||
            (!draft.text.trim() &&
                !draft.files?.length &&
                (draft.source || draft.apart || draft.aside));
        return over ? upToDate(draft.aside ?? empty()) : draft;
    }

    /** Whether it is gone from the server. Rejects when nobody can tell. */
    async function takeOff(from: CaptureServer, item: Captured, id: string): Promise<boolean> {
        // The answer can be lost with the request done or not. Deleting is safe to repeat.
        for (let tries = 0; ; tries += 1) {
            try {
                await from.remove(item.kind, id);
                return true;
            } catch (error) {
                onError(error);
                const problem = kindOf(error);
                if (problem?.kind === "not-found") return true;
                if (problem && madeNothing(problem)) return false;
                if (tries) throw error;
            }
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
            const [draft, items, projects] = await Promise.all([
                store.captureDraft(),
                store.captured(),
                store.mark(PROJECTS),
            ]);
            all = items;
            const kept = left(upToDate({ ...empty(), ...draft }));
            written = kept;
            publish({ draft: kept, projects: parse(projects, []) });
        },

        /** The sheet opens. What was chosen there without a text is forgotten. */
        begin() {
            publish({ draft: upToDate(worthKeeping(state.draft) ?? empty()) });
        },

        /** A message becomes the text of the sheet. What was half written there waits. */
        take(
            fields: Pick<CaptureDraft, "kind" | "text" | "project" | "thread" | "files"> & {
                source: CaptureSource | null;
            }
        ): Promise<void> {
            const aside = worthKeeping(left(state.draft));
            publish({ draft: { ...empty(), ...fields, apart: true, aside, untouched: true } });
            return writeDraft();
        },

        /** The sheet closes. */
        end() {
            const draft = left(state.draft);
            if (draft === state.draft) return;
            publish({ draft });
            void writeDraft().then(onFilesDone, onError);
        },

        /** Every change of the sheet. Rejects when the device could not keep it. */
        change(fields: Partial<CaptureDraft>): Promise<void> {
            const draft = { ...state.draft, ...fields, untouched: false };
            // A written task stays where it was shown to go, whatever is looked at meanwhile.
            if (draft.kind === "task" && draft.text.trim()) draft.project ??= state.project;
            publish({ draft });
            return writeDraft();
        },

        /**
         * Rejects only when the device could not keep it; then the text is still in the draft.
         * `isOpen` says whether the person still sees the sheet: only then is a text that was
         * not saved given back to it. `onKept` is called once it is on the device and the draft is
         * the next one's: the server is not waited for there.
         */
        async save(isOpen: () => boolean, onKept?: () => void): Promise<CaptureOutcome> {
            const { draft, project } = state;
            const { aside, untouched: _, ...own } = draft;
            const item: Captured = {
                ...own,
                day: draft.day && draft.day > today() ? draft.day : today(),
                project: draft.kind === "task" ? project : draft.project,
                id: newId(),
                createdAt: now(),
                triedAt: null,
                refusals: 0,
                stopped: null,
            };
            await writing?.catch(onError);
            const next = aside ? upToDate(aside) : empty();
            await store.moveCapture({ draft: aside ? next : null, put: item });
            written = next;
            all = [...all, item];
            // Typed while it was being kept: that stays.
            publish(state.draft === draft ? { draft: next } : {});
            onKept?.();
            if (item.kind === "task" && item.project) lastProject.set(item.project.id);
            if (!server) {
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
                    const tell = late === "saved" && state.notice?.item.id === item.id;
                    if (tell) told(item, "saved");
                    if (!tell || item.files?.length) void flush();
                });
                return "kept";
            }
            if (step === "saved") {
                told(item, "saved");
                if (item.files?.length) void flush();
                else if (itemOf(item.id)) later();
                return "saved";
            }
            const unsaved = itemOf(item.id);
            if (step !== "later" && unsaved && isOpen()) {
                const back = takeBack(unsaved).then(
                    () => true,
                    (error: unknown) => void onError(error)
                );
                // Otherwise it is still in the list, and is sent from there.
                if (await back) return step;
            }
            // One that is not sent any more is shown as such, where the person can decide.
            if (!unsaved?.stopped) told(item, "kept");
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
                    const waits = itemOf(item.id);
                    if (!waits || waits.triedAt !== null || active.has(item.id)) {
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
                    onTaken(item);
                });
                over();
                return true;
            } catch (error) {
                onError(error);
                tell({ kind: "not-undone", item, canUndo: false });
                return false;
            }
        },

        /** For one that is not sent any more: once more. */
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

        /** It was sent from the list of to-dos: it need not go from here any more. */
        async forget(id: string, serverId: string) {
            const item = itemOf(id);
            // One that is being sent gets the same answer.
            if (!item || active.has(id)) return;
            await remove(id);
            made.set(id, serverId);
            if (state.notice?.item.id === id) told(item, "saved");
        },

        async discard(id: string) {
            const item = itemOf(id);
            await remove(id);
            if (item) onTaken(item);
            if (item?.files?.length) onFilesDone();
        },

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
