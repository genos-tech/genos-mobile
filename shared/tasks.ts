/**
 * The tasks on the device. Everything a task screen shows is one page, kept whole: my tasks, the
 * projects, the tasks of one project, one task with its comments. A page is shown from the device
 * at once and asked for again while it is on a screen, so it also opens without a network.
 */
import type { AskAction } from "./ai-asks";
import { ApiError } from "./api";
import { createTurns } from "./in-turn";
import { applyReaction } from "./reactions";
import type { Person } from "./mentions";
import type { Project } from "./projects";
import {
    ACTIVE,
    type Found,
    type NewMilestone,
    type ProjectPlan,
    type ProjectPage,
    type SearchOptions,
    type Tag,
    type TaskChange,
    type TaskComment,
    type TaskPage,
    type TaskRow,
    type TaskServer,
} from "./task-server";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export type PageKey =
    | "mine"
    | "projects"
    | `project:${number}`
    | `plan:${number}`
    | `task:${string}`;

export type PageValue<K extends PageKey> = K extends "mine"
    ? TaskRow[]
    : K extends "projects"
      ? Project[]
      : K extends `project:${number}`
        ? ProjectPage
        : K extends `plan:${number}`
          ? ProjectPlan
          : TaskPage;

export interface Page<T> {
    /**
     * "ready" as soon as there is something to show, however old. "gone": the server says that it
     * is not there, or not for this person.
     */
    status: "loading" | "ready" | "failed" | "gone";
    value: T | null;
    /** When the server last gave it. */
    asOf: number | null;
}

export interface TaskStore {
    taskPage(key: string): Promise<{ at: number; value: unknown } | null>;
    /** With `most`, only that many of the pages that start like `key` stay: the latest ones. */
    putTaskPage(
        key: string,
        at: number,
        value: unknown,
        most?: { like: string; count: number }
    ): Promise<void>;
    removeTaskPage(key: string): Promise<void>;
    /** Removes the pages of all other projects, and of their tasks. */
    keepTaskPagesOf(projectIds: number[]): Promise<void>;
}

export interface TasksOptions {
    store: TaskStore;
    /** Null in a build with no servers. */
    server: TaskServer | null;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const LOADING: Page<never> = { status: "loading", value: null, asOf: null };
/** One change often comes as several events; one new answer has them all. */
const SOON_MS = 1_000;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
/** Pages of single tasks that stay on the device. */
export const KEEP_TASKS = 200;
const PROJECT_CHAT = 3;
/** How long an answer beside a task page is good for. */
const BESIDE_MS = 60_000;
/** Without a connection that tells about comments, an open task asks for them. */
const TALK_MS = 20_000;

/** The project that a page is from, when it is from one. */
function projectOf(key: PageKey, value: unknown): number | null {
    if (key.startsWith("project:")) return Number(key.slice("project:".length));
    if (key.startsWith("plan:")) return Number(key.slice("plan:".length));
    return key.startsWith("task:") ? ((value as TaskPage | null)?.task.projectId ?? null) : null;
}

/** genos-api itself said no, not something between the app and it. */
const isGone = (error: unknown): boolean =>
    error instanceof ApiError &&
    error.fromApi &&
    (error.kind === "not-found" || error.kind === "forbidden");

/**
 * The new value, but what did not change in it keeps its identity, so the screen does not draw it
 * again: a whole list, or the rows of one that has others now.
 */
function keepSame(before: unknown, after: unknown): unknown {
    if (before === null || after === null) return after;
    if (typeof before !== "object" || typeof after !== "object") return after;
    if (JSON.stringify(before) === JSON.stringify(after)) return before;
    if (Array.isArray(before) && Array.isArray(after)) {
        const idOf = (one: unknown) => (one as { id?: unknown } | null)?.id;
        const old = new Map(before.map((one: unknown) => [idOf(one), one]));
        return after.map((one: unknown) => {
            const was = old.get(idOf(one));
            return was && JSON.stringify(was) === JSON.stringify(one) ? was : one;
        });
    }
    return Object.fromEntries(
        Object.entries(after).map(([field, value]) => [
            field,
            keepSame((before as Record<string, unknown>)[field] ?? null, value),
        ])
    );
}

/** The page as it is after a change of one task. The same page when it does not have the task. */
function changed(key: PageKey, value: unknown, id: string, change: TaskChange): unknown {
    const row = <T extends TaskRow>(one: T): T => (one.id === id ? changedRow(one, change) : one);
    const rows = (list: TaskRow[]) => changedRows(list, id, change);
    // A plan shows no task rows of its own.
    if (value === null || key === "projects" || key.startsWith("plan:")) return value;
    if (key === "mine") {
        const list = value as TaskRow[];
        const next = rows(list);
        if (next === list) return list;
        // What is finished, or somebody else's now, is not in this list.
        return next.filter(
            (one, index) =>
                one === list[index] ||
                (ACTIVE.includes(one.status) &&
                    one.assignee?.userId === list[index]?.assignee?.userId)
        );
    }
    if (key.startsWith("project:")) {
        const page = value as ProjectPage;
        const next = rows(page.rows);
        return next === page.rows ? page : { ...page, rows: next };
    }
    const page = value as TaskPage;
    const children = rows(page.children);
    if (page.task.id !== id && children === page.children) return page;
    return { ...page, task: row(page.task), children };
}

/** Whether both say the same. The server keeps the fields of a body in an order of its own. */
function isSame(a: unknown, b: unknown): boolean {
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
    const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
    const keys = Object.keys(left);
    return (
        Array.isArray(a) === Array.isArray(b) &&
        keys.length === Object.keys(right).length &&
        keys.every((key) => key in right && isSame(left[key], right[key]))
    );
}

/** The request may have done its work although it failed here. */
export const isUnclear = (error: unknown): boolean =>
    !(error instanceof ApiError) ||
    (!error.unsent &&
        !error.limitReached &&
        (error.kind === "offline" || error.kind === "server"));

/** Is told of each change made here, and with null when it was not saved after all. */
export type Follower = (id: string, change: TaskChange | null) => void;

const changedRow = <T extends TaskRow>(one: T, { status, ...others }: TaskChange): T => ({
    ...one,
    ...others,
    ...status,
});

/** The rows of a search after a change of one of them. The same list when it is not in it. */
export const changedRows = (rows: TaskRow[], id: string, change: TaskChange): TaskRow[] =>
    rows.some((one) => one.id === id)
        ? rows.map((one) => (one.id === id ? changedRow(one, change) : one))
        : rows;

export function createTasks(options: TasksOptions) {
    const { store, server, now = () => Date.now(), onError = () => {} } = options;
    const pages = new Map<PageKey, Page<unknown>>();
    /** How many screens show it now. */
    const watched = new Map<PageKey, number>();
    const opening = new Map<PageKey, Promise<void>>();
    const running = new Map<PageKey, Promise<void>>();
    /** Something changed while the answer was on its way: it may not have it. */
    const again = new Set<PageKey>();
    const due = new Set<PageKey>();
    const listeners = new Set<() => void>();
    /** The pages without what is still being saved. Only this is kept on the device. */
    const truth = new Map<PageKey, unknown>();
    /** What was changed here, and when it was saved, by a count. Not yet: null. */
    let changes: { id: string; change: TaskChange; saved: number | null }[] = [];
    let count = 0;
    /** Answers to searches that are on their way. */
    let searching = 0;
    const followers = new Set<Follower>();
    const inTurn = createTurns();
    /** What is written to one task goes one after the other. */
    const writes = createTurns();
    /** Comments nobody knows about whether they arrived, with those that were there before. */
    const unclear = new Map<string, { body: unknown[]; known: Set<number> }>();
    /** Comments on their way, by task. */
    const sending = new Map<string, { body: unknown[]; done: Promise<void> }>();
    /** New milestones whose answer was lost, with those that were there before. */
    const lost = new Map<string, Set<number>>();
    let offline = false;
    /** What is asked beside a page, by name: the answer, and since when. */
    const beside = new Map<string, { at: number; answer: Promise<unknown> }>();
    let timer: number | undefined;
    let retry: number | undefined;
    let talk: number | undefined;
    let connected = false;
    /** The connection tells when a comment changes (`server.features`). */
    let toldOfComments = false;
    /** Tasks whose comments are being asked for after such an event, and those heard of again. */
    const hearing = new Set<PageKey>();
    const heardAgain = new Set<PageKey>();
    let pause = FIRST_PAUSE_MS;
    let stopped = false;

    const tell = () => listeners.forEach((listener) => listener());
    const get = <K extends PageKey>(key: K) => (pages.get(key) ?? LOADING) as Page<PageValue<K>>;
    /** Without a value: it is not here, or not for this person. */
    function set(key: PageKey, status: "loading" | "failed" | "gone", asOf: number | null = null) {
        truth.delete(key);
        pages.set(key, { status, value: null, asOf });
        tell();
    }
    /** With what is still being saved. */
    const shown = (key: PageKey, value: unknown) =>
        changes.reduce(
            (page, { id, change, saved }) =>
                saved === null ? changed(key, page, id, change) : page,
            value
        );
    function put(key: PageKey, value: unknown, asOf: number) {
        truth.set(key, value);
        pages.set(key, {
            status: "ready",
            value: keepSame(get(key).value, shown(key, value)),
            asOf,
        });
        tell();
    }
    /** After another choice, or a no to one. */
    function show() {
        for (const [key, value] of truth) {
            const page = get(key);
            pages.set(key, { ...page, value: keepSame(page.value, shown(key, value)) });
        }
        tell();
    }

    const ask = (from: TaskServer, key: PageKey): Promise<unknown> => {
        if (key === "mine") return from.mine();
        if (key === "projects") return from.countedProjects();
        const [kind, id = ""] = key.split(":");
        if (kind === "task") return from.task(id);
        if (kind === "plan") return from.plan(Number(id));
        return from.project(Number(id), (truth.get(key) as ProjectPage | undefined) ?? undefined);
    };

    /** The device's copy, once. */
    function open(key: PageKey): Promise<void> {
        let done = opening.get(key);
        if (!done) {
            done = store
                .taskPage(key)
                .then((kept) => {
                    if (stopped || pages.has(key)) return;
                    if (kept) put(key, kept.value, kept.at);
                    // Nothing will come: there is no server to ask, or no way to it.
                    else if (!server || offline) set(key, "failed");
                })
                .catch((error: unknown) => {
                    opening.delete(key);
                    onError(error);
                });
            opening.set(key, done);
        }
        return done;
    }

    /** It is on the screen. That the device cannot keep it is no reason to hide it. */
    const keep = (key: PageKey, at: number, value: unknown) =>
        store
            .putTaskPage(
                key,
                at,
                value,
                key.startsWith("task:") ? { like: "task:", count: KEEP_TASKS } : undefined
            )
            .catch(onError);

    /** Nothing stays on the device of a project that this person is no longer in. */
    async function forget(projects: Project[]) {
        const ids = new Set(projects.map((project) => project.id));
        for (const [key, page] of pages) {
            const project = projectOf(key, page.value);
            if (project === null || ids.has(project)) continue;
            // On a screen: the server says whether it may still be seen.
            if (watched.has(key)) void refresh(key);
            else {
                pages.delete(key);
                truth.delete(key);
                opening.delete(key);
            }
        }
        await store.keepTaskPagesOf([...ids]).catch(onError);
    }

    /** New comments of the tasks that are on a screen. */
    function listen(from: TaskServer) {
        if (toldOfComments) return;
        talk ??= setTimeout(() => {
            talk = undefined;
            const keys = [...watched.keys()].filter((key) => key.startsWith("task:"));
            if (!keys.length || stopped) return;
            void Promise.all(keys.map((key) => hear(from, key as `task:${string}`))).then(() =>
                listen(from)
            );
        }, TALK_MS);
    }

    /** False when the comments were not taken. */
    async function hear(from: TaskServer, key: `task:${string}`): Promise<boolean> {
        const before = get(key);
        if (offline || running.has(key) || before.status !== "ready" || !before.value)
            return false;
        const comments = await from.comments(key.slice("task:".length)).catch(() => null);
        // Meanwhile the whole page may have come again.
        if (!comments || stopped || get(key) !== before) return false;
        const said = truth.get(key) as TaskPage;
        const value = keepSame(said, { ...said, comments });
        if (value === said) return true;
        const at = before.asOf ?? now();
        put(key, value, at);
        await keep(key, at, value);
        return true;
    }

    /** A comment of this task changed: its comments are asked for, if it is on a screen. */
    async function commented(key: `task:${string}`) {
        if (!server || !watched.has(key)) return;
        // The page on its way may have been read before the change.
        if (running.has(key)) return void again.add(key);
        if (hearing.has(key)) return void heardAgain.add(key);
        hearing.add(key);
        do {
            heardAgain.delete(key);
            // Not taken: the whole page is asked for, which is tried again when it fails.
            if (!(await hear(server, key))) soon(key);
        } while (heardAgain.has(key) && !stopped);
        hearing.delete(key);
    }

    const openTasks = () =>
        [...watched.keys()].filter((key): key is `task:${string}` => key.startsWith("task:"));

    async function load(from: TaskServer, key: PageKey) {
        await open(key);
        do {
            again.delete(key);
            const at = now();
            const asked = ++count;
            try {
                let value = await ask(from, key);
                if (stopped) return;
                for (const { id, change, saved } of changes) {
                    // Saved after this was asked for: the answer may not have it.
                    if (saved !== null && saved > asked) value = changed(key, value, id, change);
                }
                put(key, value, at);
                await keep(key, at, value);
                // My tasks come with the projects.
                const projects = key === "projects" || key === "mine" ? await from.known() : null;
                if (projects) await forget(projects);
                pause = FIRST_PAUSE_MS;
            } catch (error) {
                if (stopped) return;
                if (isGone(error)) {
                    set(key, "gone", at);
                    await store.removeTaskPage(key).catch(onError);
                    return;
                }
                onError(error);
                if (get(key).value === null) set(key, "failed");
                return later();
            }
        } while (again.has(key) && !stopped);
    }

    function refresh(key: PageKey): Promise<void> {
        if (!server || stopped) return open(key);
        const current = running.get(key);
        if (current) {
            again.add(key);
            return current;
        }
        const mine = load(server, key).finally(() => running.delete(key));
        running.set(key, mine);
        return mine;
    }

    /** All that is on a screen. */
    const refreshShown = () => Promise.all([...watched.keys()].map(refresh)).then(() => {});

    /** Tried again by itself only while someone looks at it. */
    function later() {
        if (retry !== undefined || stopped) return;
        retry = setTimeout(() => {
            retry = undefined;
            void refreshShown();
        }, pause);
        pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    }

    function soon(key: PageKey) {
        if (!watched.has(key)) return;
        due.add(key);
        timer ??= setTimeout(() => {
            timer = undefined;
            const keys = [...due];
            due.clear();
            keys.filter((one) => watched.has(one)).forEach((one) => void refresh(one));
        }, SOON_MS);
    }

    const lists = () => [...watched.keys()].filter((key) => !key.startsWith("task:"));

    /** Whether a comment like this is there that was not there before. */
    async function arrived(from: TaskServer, id: string): Promise<boolean> {
        const sent = unclear.get(id);
        if (!sent) return false;
        const found = (await from.comments(id)).some(
            (one) =>
                one.by.userId === from.me && !sent.known.has(one.id) && isSame(one.body, sent.body)
        );
        if (found) unclear.delete(id);
        return found;
    }

    async function send(from: TaskServer, id: string, body: unknown[]): Promise<void> {
        const last = unclear.get(id);
        const again = last && isSame(last.body, body) ? last : null;
        if (again && (await arrived(from, id))) return;
        // The page here can be older than a comment with the same words.
        const known = again?.known ?? new Set((await from.comments(id)).map((one) => one.id));
        try {
            await from.comment(id, body);
            unclear.delete(id);
        } catch (error) {
            if (!isUnclear(error)) throw error;
            unclear.set(id, { body, known });
            if (await arrived(from, id).catch(() => false)) return;
            onError(error);
            throw error;
        }
    }

    /** The comments of a task as they are now, here and on the device. */
    function amend(id: string, change: (comments: TaskComment[]) => TaskComment[]) {
        const key = `task:${id}` as const;
        const said = truth.get(key) as TaskPage | undefined;
        if (!said) return;
        const value = { ...said, comments: change(said.comments) };
        const at = get(key).asOf ?? now();
        put(key, value, at);
        void keep(key, at, value);
    }

    const online = (): TaskServer => {
        if (!server || offline) throw new ApiError("offline", undefined, false, true);
        return server;
    };

    /** The task itself, and the open ones that show it as a part of them or wait for it. */
    function touched(id: string) {
        soon(`task:${id}`);
        for (const key of watched.keys()) {
            if (!key.startsWith("task:")) continue;
            const page = get(key as `task:${string}`).value;
            const named = [...(page?.children ?? []), ...(page?.task.blockedBy ?? [])];
            if (named.some((one) => one.id === id)) soon(key);
        }
        lists().forEach(soon);
    }

    return {
        get,
        isOffline: () => offline,

        /** The id of the person whose app this is. */
        me: server?.me ?? null,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        refresh,

        /** While a page is on a screen: it is asked for now, and again when something happens. */
        watch(key: PageKey) {
            watched.set(key, (watched.get(key) ?? 0) + 1);
            void refresh(key);
            if (server && key.startsWith("task:")) listen(server);
            let on = true;
            return () => {
                if (!on) return;
                on = false;
                const left = (watched.get(key) ?? 1) - 1;
                if (left) watched.set(key, left);
                else watched.delete(key);
            };
        },

        /** The person asked for another try: the screen shows that it is under way. */
        retry(key: PageKey) {
            if (get(key).status === "failed") set(key, "loading");
            return refresh(key);
        },

        /**
         * Shown at once wherever the task is, then saved. Rejects when it was not saved, and what
         * was there before is back.
         */
        async change(id: string, change: TaskChange): Promise<void> {
            if (!server || offline) throw new ApiError("offline", undefined, false, true);
            const mine: (typeof changes)[number] = { id, change, saved: null };
            changes.push(mine);
            show();
            followers.forEach((follower) => follower(id, change));
            try {
                // One after the other: the last choice must be the one that stays.
                const made = await writes(id, () => server.change(id, change));
                // As it was made on what the server had.
                if (made) mine.change = change = made;
                mine.saved = ++count;
                for (const [key, before] of truth) {
                    const value = changed(key, before, id, change);
                    if (value === before) continue;
                    truth.set(key, value);
                    void keep(key, get(key).asOf ?? now(), value);
                }
            } catch (error) {
                changes = changes.filter((one) => one !== mine);
                followers.forEach((follower) => follower(id, null));
                onError(error);
                throw error;
            } finally {
                // Only an answer that is still on its way can need the saved ones.
                if (!running.size && !searching)
                    changes = changes.filter((one) => one.saved === null);
                show();
                void refreshShown();
            }
        },

        /**
         * Rejects when it is not sure that the comment is there: the text must stay then. The same
         * text can be sent again. One that did arrive is found and not written twice.
         */
        async comment(id: string, body: unknown[]): Promise<void> {
            if (!server || offline) throw new ApiError("offline", undefined, false, true);
            const now = sending.get(id);
            // The same screen can be left and opened again while it goes.
            if (now && isSame(now.body, body)) return now.done;
            const done = send(server, id, body).finally(() => {
                if (sending.get(id)?.done === done) sending.delete(id);
            });
            sending.set(id, { body, done });
            await done;
            void refresh(`task:${id}`);
        },

        /**
         * One that was written outside of the app's screens, under an id it was maybe sent with
         * already: it is added once, however often it is sent. Rejects as every request does.
         */
        async commentOnce(id: string, body: unknown[], correlationId: string): Promise<void> {
            await online().comment(id, body, correlationId);
            void refresh(`task:${id}`);
        },

        /**
         * Adds the person's reaction to a comment, or takes it back when it is there. Shown at
         * once; rejects when the server does not take it, and it is as before.
         */
        async react(id: string, commentId: number, emoji: string): Promise<void> {
            const from = online();
            const me = from.me;
            const comment = get(`task:${id}`).value?.comments.find((one) => one.id === commentId);
            // What the person saw when they tapped says what they want.
            const on = !comment?.reactions?.some(
                (one) => one.emoji === emoji && one.user?.userId === me
            );
            const set = (there: boolean) =>
                amend(id, (comments) =>
                    comments.map((one) =>
                        one.id === commentId
                            ? {
                                  ...one,
                                  reactions: applyReaction(
                                      one.reactions ?? [],
                                      there
                                          ? {
                                                kind: "add",
                                                reaction: {
                                                    id: `mine-${emoji}`,
                                                    emoji,
                                                    user: { userId: me },
                                                },
                                            }
                                          : { kind: "remove", userId: me, emoji }
                                  ),
                              }
                            : one
                    )
                );
            set(on);
            return inTurn(`${id}:${commentId}`, () =>
                from.react(id, commentId, emoji, on).then(
                    () => void commented(`task:${id}`),
                    (error: unknown) => {
                        set(!on);
                        onError(error);
                        throw error;
                    }
                )
            );
        },

        /** The new words show when the server has them. */
        async editComment(id: string, commentId: number, body: unknown[]): Promise<void> {
            await online().editComment(id, commentId, body);
            amend(id, (comments) =>
                comments.map((one) => (one.id === commentId ? { ...one, body } : one))
            );
            void commented(`task:${id}`);
        },

        /** Rejects when the server does not take it. */
        async askAct(id: string, askId: number, action: AskAction): Promise<void> {
            await online().askAct(id, askId, action);
            await refresh(`task:${id}`);
        },

        /** Gone at once; back where it was when the server does not take it. */
        async deleteComment(id: string, commentId: number): Promise<void> {
            const from = online();
            const before = get(`task:${id}`).value?.comments ?? [];
            const gone = before.find((one) => one.id === commentId);
            amend(id, (comments) => comments.filter((one) => one.id !== commentId));
            try {
                await from.deleteComment(id, commentId);
            } catch (error) {
                if (gone)
                    amend(id, (comments) =>
                        [...comments.filter((one) => one.id !== commentId), gone].sort(
                            (a, b) => a.at - b.at || a.id - b.id
                        )
                    );
                onError(error);
                throw error;
            }
            void commented(`task:${id}`);
        },

        /** For what is not kept on the device. Rejects without a connection. */
        async ask<T>(read: (server: TaskServer) => Promise<T>): Promise<T> {
            return read(online());
        },

        /**
         * What a task page shows beside the task: asked for only once the page and its comments
         * have come, and not again within a short time. Rejects without a connection.
         */
        async beside<T>(
            id: string,
            name: string,
            read: (server: TaskServer) => Promise<T>
        ): Promise<T> {
            await running.get(`task:${id}`);
            const kept = beside.get(name);
            if (kept && now() - kept.at < BESIDE_MS) return kept.answer as Promise<T>;
            const answer = read(online());
            beside.set(name, { at: now(), answer });
            // A failure is not kept: the next look asks again.
            answer.catch(() => beside.delete(name));
            return answer;
        },

        /** It was changed: the next look asks again. */
        forgetBeside(name: string) {
            beside.delete(name);
        },

        /** Whether any task kept of the project has an effort: a field that nobody uses is not
         *  shown. From what is here already; nothing is asked of the server. */
        async usesEffort(projectId: number): Promise<boolean> {
            const key = `project:${projectId}` as const;
            const held = get(key).value ?? ((await store.taskPage(key))?.value as ProjectPage);
            return !!held?.rows.some((row) => row.hasEffort);
        },

        /** Puts a task in the bin, and takes it off the lists. */
        async remove(id: string): Promise<void> {
            await online().remove(id);
            void refreshShown();
        },

        /**
         * Changes something about a task, and reads the page of `id` again. In its turn: `work`
         * may read the task first and write what it made of it.
         */
        async relate(id: string, work: (server: TaskServer) => Promise<void>): Promise<void> {
            online();
            await writes(id, () => work(online()));
            await refresh(`task:${id}`);
            void refreshShown();
        },

        /** Returns when the new task is on the page. Rejects when it was not added. */
        async addSubTask(
            id: string,
            projectId: number,
            title: string,
            correlationId: string
        ): Promise<void> {
            await online().addSubTask(id, projectId, title, correlationId);
            await refresh(`task:${id}`);
            void refreshShown();
        },

        /**
         * Returns the id of the milestone's task, once it is on the plan. The server makes one for
         * every request: where an answer was lost, the plan says whether it was made.
         */
        async addMilestone(projectId: number, fields: NewMilestone): Promise<string> {
            const key = `plan:${projectId}` as const;
            const about = JSON.stringify([projectId, fields.title]);
            // From the server itself: a copy that could not be renewed must not pass for an answer.
            const made = async (known: Set<number>) =>
                (await online().plan(projectId)).milestones.find(
                    (one) => !known.has(one.id) && one.title === fields.title
                )?.taskId;
            const before = lost.get(about);
            const known =
                before ??
                new Set(
                    (get(key).value ?? (await online().plan(projectId))).milestones.map(
                        (one) => one.id
                    )
                );
            let id = before && (await made(before));
            if (!id) {
                try {
                    id = await online().createMilestone(projectId, fields);
                } catch (error) {
                    if (!isUnclear(error)) throw error;
                    lost.set(about, known);
                    id = await made(known).catch(() => undefined);
                    if (!id) throw error;
                }
            }
            lost.delete(about);
            await refresh(key);
            void refreshShown();
            return id;
        },

        /** The project's tags. Null: they could not be asked. */
        tags: (projectId: number): Promise<Tag[] | null> =>
            server && !offline
                ? server.tags(projectId).catch((error: unknown) => {
                      onError(error);
                      return null;
                  })
                : Promise.resolve(null),

        /** Who a task can be given to. Null: it could not be asked. */
        people: (projectId: number): Promise<Person[] | null> =>
            server && !offline
                ? server.people(projectId).catch((error: unknown) => {
                      onError(error);
                      return null;
                  })
                : Promise.resolve(null),

        /** Rejects without a connection. */
        async search(query: string, where?: SearchOptions): Promise<Found> {
            if (!server) throw new ApiError("offline");
            const asked = ++count;
            searching += 1;
            try {
                const found = await server.search(query, where);
                // Not saved yet, or after this was asked for: the answer may not have it.
                const rows = changes.reduce(
                    (now, { id, change, saved }) =>
                        saved === null || saved > asked ? changedRows(now, id, change) : now,
                    found.rows
                );
                return { ...found, rows };
            } finally {
                searching -= 1;
            }
        },

        /** For an answer to a search, which is not one of the pages here. */
        follow(follower: Follower): () => void {
            followers.add(follower);
            return () => void followers.delete(follower);
        },

        /**
         * There is no event for a changed task as such, but its card in the project's chat is
         * written again with every change. A comment has `task.comment_changed`; a server without
         * it tells only of replies to the card, and `listen` asks for the rest.
         */
        onEvent(name: string, payload: unknown) {
            const event = (payload ?? {}) as Record<string, unknown>;
            if (name === "server.features") {
                if (event.taskComments !== true) return;
                toldOfComments = true;
                clearTimeout(talk);
                talk = undefined;
                // Said late: what changed before it was not told. Said while connecting, the
                // pages that are asked for on the connection have it.
                if (connected) openTasks().forEach((key) => void commented(key));
            } else if (name === "task.comment_changed") {
                if (event.taskId != null) void commented(`task:${String(event.taskId)}`);
            } else if (name === "activity.created") {
                const { taskId } = (event.meta ?? {}) as Record<string, unknown>;
                if (taskId != null) touched(String(taskId));
            } else if (
                (name === "message.created" || name === "message.updated") &&
                event.channelKind === PROJECT_CHAT
            ) {
                if (event.isThreadReply === true) {
                    // It names the card and not the task, so the open one is asked for again.
                    [...watched.keys()].filter((key) => key.startsWith("task:")).forEach(soon);
                } else if (event.taskId != null) {
                    touched(String(event.taskId));
                }
            } else if (name === "membership.removed") {
                [...watched.keys()].forEach(soon);
                // Also when no task is on a screen now.
                void refresh("mine");
            }
        },

        /** The live connection is up. What happened before that is in the new answers. */
        onConnected() {
            connected = true;
            offline = false;
            pause = FIRST_PAUSE_MS;
            clearTimeout(retry);
            retry = undefined;
            tell();
            // This person may have left a project while there was no connection.
            if ([...pages].some(([key, { value }]) => projectOf(key, value) !== null)) {
                void refresh("projects");
            }
            return refreshShown();
        },

        /** The connection is gone: nothing tells of comments until one says so again. */
        onDropped() {
            connected = false;
            toldOfComments = false;
            if (server && openTasks().length) listen(server);
        },

        /** There has been no connection for a while. */
        onOffline() {
            offline = true;
            for (const key of watched.keys()) {
                if (get(key).status === "loading" && !running.has(key)) {
                    pages.set(key, { ...LOADING, status: "failed" });
                }
            }
            tell();
        },

        stop() {
            stopped = true;
            clearTimeout(timer);
            clearTimeout(retry);
            clearTimeout(talk);
        },
    };
}

export type Tasks = ReturnType<typeof createTasks>;
