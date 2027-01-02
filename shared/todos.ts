/**
 * The person's to-dos on the device. The list is shown from the device at once. What the person
 * changes is written down there first, shown at once and sent when the server can be reached.
 *
 * Nothing is made twice: a change only sets values, and a new to-do goes with an id of our own, for
 * which the server keeps one to-do. So a try with no clear answer is simply made again. And nothing
 * is lost: a change leaves the device only when the server has it, or says that it cannot be done.
 */
import { ApiError } from "./api";
import type { Captured } from "./capture";
import { bodyOf, titleOf } from "./capture-server";
import { isDueOn } from "./repeats";
import type {
    RepeatFields,
    TagFields,
    Todo,
    TodoFields,
    TodoList,
    TodoRepeat,
    TodoServer,
    TodoTag,
} from "./todo-server";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export interface TodoStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** What the person changed of one to-do and the server does not have yet, as far as is known. */
interface Change {
    /** The server's id, or our own while `make` is set. */
    id: string;
    /** It is not on the server yet, as far as is known: what it is made from. */
    make: Todo | null;
    /** What it was when it was changed: it can leave the list while the change waits. */
    was?: Todo;
    /** Quick capture sends it too, with the same id. */
    captured?: boolean;
    set: TodoFields;
    /** When it was ticked. */
    doneAt?: number;
    /** Null takes the reminder away. */
    remindAt?: number | null;
    /** It is deleted, and that is sent from this moment on: until then it can be taken back. */
    removeAt?: number;
    /** It was sent with no clear answer since: the server may have some of it. */
    tried: boolean;
    /** The server did not take the text. It is not sent any more until the person says so. */
    stopped?: boolean;
}

/** A to-do as the person sees it, with what is still on its way. */
export interface ShownTodo extends Todo {
    /** The same from the moment it was written, also when the server has given it an id. */
    key: string;
    remindAt: number | null;
    /** Something of it is only on this device, and it is not known when it can be sent. */
    waits: boolean;
    /** The server did not take its text. */
    refused: boolean;
}

export interface TodosState {
    /** "ready" as soon as there is a list to show, however old. */
    status: "loading" | "ready" | "failed";
    todos: ShownTodo[];
    tags: TodoTag[];
    /** Those that come again. */
    repeats: TodoRepeat[];
    /** When the server last gave the list. */
    asOf: number | null;
    offline: boolean;
    /** The title of one that was put back, because the server did not take a change of it. */
    putBack: string | null;
}

export interface TodosOptions {
    store: TodoStore;
    /** Null in a build with no servers. */
    server: TodoServer | null;
    /** What waits in quick capture. */
    captured?: () => Captured[];
    /** One that waits there is on the server now, by this id: it need not be sent any more. */
    onMade?: (id: string, serverId: string) => void;
    newId: () => string;
    /** The person's own day, such as "2026-03-04". */
    today: () => string;
    /** How long a deleted one can be taken back, in milliseconds. */
    noticeMs?: () => number;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const LIST = "todos.list";
const CHANGES = "todos.changes";
/** One change often comes as several events; one new answer has them all. */
const SOON_MS = 1_000;
/** Without the list on a screen it is asked for only so often, so that it is there offline. */
const OLD_MS = 30 * 60_000;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
/** A reminder whose time passed while there was no network comes as soon as possible. */
const SOONEST_REMINDER_MS = 60_000;
/** The server made it, and it was deleted since. */
const GONE = "correlation_item_unavailable";
/** The person typed these. */
const TEXT = ["title", "notes"] as const;

/** Deleted somewhere else: what was asked for is so. */
const isGoneAlready = (error: unknown) =>
    error instanceof ApiError && error.fromApi && error.kind === "not-found";

const isSame = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function parse<T>(text: string | null): T | null {
    try {
        return text ? (JSON.parse(text) as T) : null;
    } catch {
        return null;
    }
}

/** Some of the fields, and only those that are there. */
function pick(set: TodoFields, isWanted: (field: string) => boolean): TodoFields | null {
    const some = Object.entries(set).filter(([field]) => isWanted(field));
    return some.length ? (Object.fromEntries(some) as TodoFields) : null;
}
const isText = (field: string) => (TEXT as readonly string[]).includes(field);

/** A text of quick capture as the to-do that the server makes of it. */
const fromCapture = (item: Captured, id = item.id): Todo => ({
    id,
    day: item.day ?? "",
    title: titleOf(item.text),
    notes: bodyOf(item),
    done: false,
    doneAt: null,
    parentId: null,
    tagId: item.tagId ?? null,
    order: 0,
    app: null,
});

export function createTodos(options: TodosOptions) {
    const { store, server, newId, today, now = Date.now, onError = () => {} } = options;
    const { captured = () => [], onMade = () => {}, noticeMs = () => 4_000 } = options;
    const listeners = new Set<() => void>();
    /** As the server gave it, with what it has said yes to since. Only this is kept as the list. */
    let truth: TodoList = { items: [], tags: [], reminders: {}, repeats: [] };
    let asOf: number | null = null;
    /** A day of which everything is asked for: that of an old one which a link opened. */
    let whole: string | null = null;
    /** A new map for each change, so that one can be taken back. In the order they are sent. */
    let changes: ReadonlyMap<string, Change> = new Map();
    /** The ids that some had before. */
    const later = new Map<string, string>();
    /** And the first one of each. */
    const keys = new Map<string, string>();
    let state: TodosState = {
        status: "loading",
        todos: [],
        tags: [],
        repeats: [],
        asOf: null,
        offline: false,
        putBack: null,
    };
    /** Counts what the server took: a list that was asked for before that can be older. */
    let taken = 0;
    /** How often the list came from the server. */
    let loads = 0;
    /** Repeating ones and days for which the server made none. They are not asked for again. */
    const refusedRepeats = new Set<string>();
    let watched = 0;
    let stopped = false;
    let loading: Promise<void> | null = null;
    let loadAgain = false;
    let sending: Promise<void> | null = null;
    let sendAgain = false;
    let timer: number | undefined;
    let retry: number | undefined;
    let held: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let writing: Promise<void> | null = null;
    let written: ReadonlyMap<string, Change> = changes;

    /** The id it has now, for one that it had. */
    function idOf(id: string): string {
        let last = id;
        for (let next = later.get(last); next !== undefined; next = later.get(last)) last = next;
        return last;
    }

    function rename(from: string, to: string) {
        if (from === to) return;
        later.set(from, to);
        keys.set(to, keys.get(from) ?? from);
    }

    function shown(): ShownTodo[] {
        const waits = state.offline || retry !== undefined;
        const all = new Map<string, ShownTodo>();
        const add = (todo: Todo, more: Partial<ShownTodo> = {}) =>
            all.set(todo.id, {
                ...todo,
                key: keys.get(todo.id) ?? todo.id,
                remindAt: null,
                waits: false,
                refused: false,
                ...more,
            });
        for (const todo of truth.items) {
            add(todo, { remindAt: todo.done ? null : (truth.reminders[todo.id] ?? null) });
        }
        const removed = new Set<string>();
        for (const item of captured()) {
            if (item.kind !== "todo" || later.has(item.id) || changes.has(item.id)) continue;
            add(fromCapture(item), { remindAt: item.remindAt, waits, refused: !!item.stopped });
        }
        for (const change of changes.values()) {
            const { id, make, set, removeAt } = change;
            if (removeAt !== undefined) {
                all.delete(id);
                removed.add(id);
                continue;
            }
            const from = make ?? change.was;
            // Not in the list any more: the server says what became of it when this is sent.
            if (from && !all.has(id)) add(from);
            const before = all.get(id);
            if (!before) continue;
            const next = { ...before, ...set, waits, refused: !!change.stopped };
            if (next.done !== before.done)
                next.doneAt = next.done ? (change.doneAt ?? now()) : null;
            if (change.remindAt !== undefined) next.remindAt = change.remindAt;
            if (next.done) next.remindAt = null;
            all.set(id, next);
        }
        const old = new Map(state.todos.map((todo) => [todo.id, todo]));
        return [...all.values()].flatMap((todo) => {
            let next = todo;
            if (todo.parentId !== null) {
                if (removed.has(todo.parentId)) return [];
                const parent = all.get(todo.parentId);
                // A part goes where the whole goes.
                next = parent
                    ? { ...todo, day: parent.day, tagId: parent.tagId }
                    : { ...todo, parentId: null };
            }
            // The same object when nothing of it changed, so that its row is not drawn again.
            const before = old.get(next.id);
            return [before && isSame(before, next) ? before : next];
        });
    }

    function publish(change: Partial<TodosState> = {}) {
        state = { ...state, ...change };
        const tags = isSame(state.tags, truth.tags) ? state.tags : truth.tags;
        const repeats = isSame(state.repeats, truth.repeats) ? state.repeats : truth.repeats;
        state = { ...state, asOf, tags, repeats, todos: shown() };
        listeners.forEach((listener) => listener());
    }

    const keepList = () => store.setMark(LIST, JSON.stringify({ at: asOf, list: truth }));

    /** One write after the other, and only the newest state is written. */
    function keepChanges(): Promise<void> {
        writing ??= (async () => {
            while (written !== changes) {
                const next = changes;
                await store.setMark(CHANGES, JSON.stringify([...next.values()]));
                written = next;
            }
        })().finally(() => {
            writing = null;
        });
        return writing;
    }

    function put(change: Change) {
        changes = new Map(changes).set(change.id, change);
    }
    function drop(id: string) {
        const next = new Map(changes);
        next.delete(id);
        changes = next;
    }

    const itemOf = (id: string) => truth.items.find((todo) => todo.id === id);

    /** Leaves out what the server has already, unless it may have something else by now. */
    function tidy(id: string) {
        const change = changes.get(id);
        const item = itemOf(id);
        if (!change || change.tried || change.make || change.removeAt !== undefined) return;
        const set = item
            ? pick(change.set, (field) => {
                  const name = field as keyof TodoFields;
                  return !isSame(change.set[name], item[name]);
              })
            : change.set;
        const { remindAt, ...others } = change;
        const reminds = remindAt !== undefined && remindAt !== (truth.reminders[id] ?? null);
        if (set && Object.keys(set).length) {
            put({ ...others, set, ...(reminds && { remindAt }) });
        } else if (reminds) put({ ...others, set: {}, remindAt });
        else drop(id);
    }

    /** Something the person does. Rejects when the device could not keep it, and undoes it then. */
    async function act(work: () => void): Promise<void> {
        const before = changes;
        work();
        const after = changes;
        publish();
        try {
            await keepChanges();
        } catch (error) {
            if (changes === after) {
                changes = before;
                publish();
            }
            throw error;
        }
        wake();
        void flush();
    }

    /** The change of one, to add to. What it was is not known for one that is nowhere. */
    function changeOf(id: string): Change {
        const known = changes.get(id);
        if (known) return { ...known, stopped: undefined };
        const item = captured().find((one) => one.id === id);
        const make = item && !later.has(id) ? fromCapture(item) : null;
        const at = item?.remindAt ?? null;
        const was = itemOf(id);
        return {
            id,
            make,
            set: {},
            tried: false,
            ...(make && { captured: true, ...(at !== null && { remindAt: at }) }),
            ...(was && { was }),
        };
    }

    function edit(id: string, fields: TodoFields, more: Partial<Change> = {}) {
        const change = changeOf(id);
        put({ ...change, ...more, set: { ...change.set, ...fields } });
        tidy(id);
    }

    /** The server took something. A list that is on its way may not have it. */
    async function took(change: Partial<TodoList>) {
        taken += 1;
        truth = { ...truth, ...change };
        await keepList();
    }
    const without = (id: string) =>
        truth.items.filter((todo) => todo.id !== id && todo.parentId !== id);
    const withItem = (item: Todo) =>
        itemOf(item.id)
            ? truth.items.map((todo) => (todo.id === item.id ? item : todo))
            : [...truth.items, item];
    function remindersWith(id: string, at: number | null) {
        const { [id]: _, ...others } = truth.reminders;
        return at === null ? others : { ...others, [id]: at };
    }

    type Step = {
        kind: "make" | "plain" | "text" | "remind" | "remove";
        send: () => Promise<void>;
    };

    /** What has to be sent next for one. Null: nothing. */
    function stepOf(from: TodoServer, change: Change): Step | null {
        const { id, make, set, removeAt, remindAt } = change;
        if (make && !(removeAt !== undefined && !change.tried && !change.captured)) {
            return {
                kind: "make",
                async send() {
                    const parent = make.parentId === null ? null : idOf(make.parentId);
                    const whole = parent === null ? undefined : itemOf(parent);
                    const made = await from.create(id, {
                        ...make,
                        parentId: whole?.id ?? null,
                        // The whole can have gone to another day since.
                        day: whole?.day ?? make.day,
                    });
                    await isMade(id, made);
                    if (captured().some((one) => one.id === id)) onMade(id, made.id);
                },
            };
        }
        if (removeAt !== undefined) {
            return {
                kind: "remove",
                async send() {
                    if (!make) await from.remove(id);
                    // Its parts went with it, and so does what was still to be sent of them.
                    for (const [part, { make: made, was }] of changes) {
                        const parent = (made ?? itemOf(part) ?? was)?.parentId;
                        if (parent && idOf(parent) === id) drop(part);
                    }
                    await took({ items: without(id), reminders: remindersWith(id, null) });
                    drop(id);
                },
            };
        }
        const plain = pick(set, (field) => !isText(field));
        // The text goes by itself: a no to the day or the tag must not hold it back.
        const fields = plain ?? pick(set, isText);
        if (fields) {
            return {
                kind: plain ? "plain" : "text",
                async send() {
                    const item = await from.change(id, fields, itemOf(id)?.day ?? "");
                    if (!item.day) item.day = fields.day ?? "";
                    await took({
                        items: itemOf(id) ? withItem(item) : truth.items,
                        ...(item.done && { reminders: remindersWith(id, null) }),
                    });
                    const now = changes.get(id);
                    if (!now) return;
                    // What was changed again meanwhile stays to be sent.
                    const left = pick(now.set, (field) => {
                        const name = field as keyof TodoFields;
                        return !(name in fields && isSame(now.set[name], fields[name]));
                    });
                    put({ ...now, set: left ?? {}, tried: false });
                },
            };
        }
        if (remindAt === undefined) return null;
        return {
            kind: "remind",
            async send() {
                if (remindAt === null) await from.cancelReminder(id);
                else await from.remind(id, Math.max(remindAt, now() + SOONEST_REMINDER_MS));
                await took({ reminders: remindersWith(id, remindAt) });
                const current = changes.get(id);
                if (!current) return;
                const { remindAt: at, ...others } = current;
                put({ ...others, ...(at !== remindAt && { remindAt: at }), tried: false });
            },
        };
    }

    /** It is on the server, and its changes and its parts belong to that id from now on. */
    async function isMade(id: string, item: Todo) {
        // All in one step: a change must never be under an id that is not in use any more.
        rename(id, item.id);
        const next = new Map<string, Change>();
        for (const [key, change] of changes) {
            if (key === id) {
                const { captured: _, ...others } = change;
                next.set(item.id, { ...others, id: item.id, make: null, tried: false });
            } else if (change.make?.parentId === id) {
                next.set(key, { ...change, make: { ...change.make, parentId: item.id } });
            } else next.set(key, change);
        }
        changes = next;
        await took({ items: withItem(item) });
    }

    /** It was deleted somewhere else. What was typed here since becomes a new one. */
    async function isGone(change: Change) {
        const { id, set } = change;
        const base = itemOf(id) ?? change.make ?? change.was;
        const typed = change.removeAt === undefined && pick(set, isText);
        drop(id);
        if (typed && base) {
            const next = newId();
            rename(id, next);
            const done = set.done ?? base.done;
            put({
                id: next,
                make: { ...base, ...set, id: next, done: false, doneAt: null },
                set: done ? { done } : {},
                doneAt: change.doneAt ?? base.doneAt ?? undefined,
                tried: false,
            });
        }
        await took({ items: without(id), reminders: remindersWith(id, null) });
        loadAgain = true;
    }

    /** The server said no. A text stays, also when it cannot be sent; the rest is put back. */
    function isRefused(change: Change, kind: Step["kind"]) {
        const { id, set } = change;
        if (kind === "make" || kind === "text") {
            return put({ ...change, tried: false, stopped: true });
        }
        const title = set.title ?? (itemOf(id) ?? change.make)?.title ?? "";
        const { remindAt, removeAt: _, ...others } = change;
        put({
            ...others,
            set: (kind === "plain" ? pick(set, isText) : set) ?? {},
            ...(kind !== "remind" && remindAt !== undefined && { remindAt }),
            tried: false,
        });
        state = { ...state, putBack: title };
    }

    const isHeld = ({ removeAt }: Change) => removeAt !== undefined && removeAt > now();

    /** "offline": the others need not be tried now. "later": this one is sent again. */
    async function sendOne(
        from: TodoServer,
        first: string
    ): Promise<"done" | "later" | "offline"> {
        for (;;) {
            const id = idOf(first);
            const change = changes.get(id);
            if (!change || change.stopped || stopped || isHeld(change)) return "done";
            // The whole goes first.
            const parent = change.make?.parentId;
            const whole = parent ? changes.get(idOf(parent)) : undefined;
            // Were the whole refused, only another try of the person sends it.
            if (whole?.make) return whole.stopped ? "done" : "later";
            const step = stepOf(from, change);
            if (!step) {
                drop(id);
                await keepChanges();
                publish();
                return "done";
            }
            if (!change.tried) {
                put({ ...change, tried: true });
                await keepChanges();
            }
            try {
                await step.send();
            } catch (error) {
                onError(error);
                const problem = error instanceof ApiError ? error : null;
                if (!problem) return "later";
                if (problem.unsent && !change.tried) {
                    const current = changes.get(id);
                    if (current) put({ ...current, tried: false });
                }
                const { kind, fromApi } = problem;
                if (kind === "offline" || kind === "signed-out") return "offline";
                const current = changes.get(id);
                if (!current) continue;
                const isNoLonger =
                    problem.code === GONE ||
                    (fromApi && kind === "not-found") ||
                    // The server says this of one that is not this person's.
                    (fromApi && kind === "forbidden" && step.kind !== "make");
                if (isNoLonger) await isGone(current);
                // Something between the app and the server can also answer 403 and 404.
                else if (kind === "rejected" || fromApi) isRefused(current, step.kind);
                else return "later";
            }
            await keepChanges();
            publish();
        }
    }

    async function sendAll(from: TodoServer) {
        const tried = new Set<string>();
        let failed = false;
        let sent = false;
        for (;;) {
            const next = [...changes.values()].find(
                (change) => !change.stopped && !isHeld(change) && !tried.has(change.id)
            );
            if (!next || stopped) break;
            sent = true;
            tried.add(next.id);
            const step = await sendOne(from, next.id).catch((error: unknown) => {
                // The device could not write.
                onError(error);
                return "later" as const;
            });
            if (step !== "done") failed = true;
            // It can have changed again meanwhile, and is sent again then.
            else if (changes.get(next.id) !== next) tried.delete(next.id);
            if (step === "offline") break;
        }
        if (failed) tryLater();
        // Without anything to send this says nothing of the server.
        else if (sent) pause = FIRST_PAUSE_MS;
        if (loadAgain) void refresh();
    }

    function tryLater() {
        if (retry !== undefined || stopped) return;
        retry = setTimeout(() => {
            retry = undefined;
            void flush();
            if (watched) void refresh();
        }, pause);
        pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
        publish();
    }

    function flush(): Promise<void> {
        if (!server || stopped) return Promise.resolve();
        sendAgain = true;
        sending ??= (async () => {
            while (sendAgain && !stopped) {
                sendAgain = false;
                await sendAll(server);
            }
        })()
            .catch(onError)
            .finally(() => {
                sending = null;
            });
        return sending;
    }

    /** What was deleted is sent when it cannot be taken back any more. */
    function wake() {
        clearTimeout(held);
        const next = Math.min(...[...changes.values()].filter(isHeld).map((one) => one.removeAt!));
        if (stopped || !Number.isFinite(next)) return;
        held = setTimeout(() => void flush(), next - now() + 1);
    }

    async function load(from: TodoServer) {
        do {
            loadAgain = false;
            const before = taken;
            const at = now();
            try {
                const list = await from.list(whole);
                if (stopped) return;
                if (taken !== before) {
                    // Something was saved after this was asked for: it may not have it.
                    loadAgain = true;
                    continue;
                }
                truth = { ...list, repeats: truth.repeats };
                asOf = at;
                loads += 1;
                pause = FIRST_PAUSE_MS;
                for (const id of [...changes.keys()]) tidy(id);
                publish({ status: "ready" });
                await keepList();
                if (written !== changes) await keepChanges();
                await makeRepeats(from);
            } catch (error) {
                onError(error);
                if (stopped) return;
                if (state.status !== "ready") publish({ status: "failed" });
                return tryLater();
            }
        } while (loadAgain && !stopped);
    }

    /** Nobody makes them on the server: the first app that is opened on a day does. */
    async function makeRepeats(from: TodoServer) {
        const day = today();
        try {
            const before = taken;
            // After the list is shown: that need not wait for this.
            const repeats = await from.repeats();
            if (stopped) return;
            // One was changed here meanwhile: this answer may be from before that.
            if (taken !== before) {
                loadAgain = true;
                return;
            }
            truth = { ...truth, repeats };
            publish();
            await keepList();
        } catch (error) {
            return onError(error);
        }
        for (const { id, rule, start, made, paused } of truth.repeats) {
            // Another device can be in tomorrow already.
            if (paused || (made !== null && made >= day) || !isDueOn(rule, start, day)) continue;
            if (refusedRepeats.has(`${id} ${day}`)) continue;
            try {
                const item = await from.makeRepeat(id, day);
                if (stopped) return;
                // Another device made it after the list was asked for.
                if (!item) {
                    refusedRepeats.add(`${id} ${day}`);
                    loadAgain = true;
                }
                await took({
                    items: item ? withItem(item) : truth.items,
                    repeats: truth.repeats.map((one) =>
                        one.id === id ? { ...one, made: day } : one
                    ),
                });
                publish();
            } catch (error) {
                // The next time the list is asked for it is tried again.
                onError(error);
            }
        }
    }

    function refresh(): Promise<void> {
        if (!server || stopped) return Promise.resolve();
        if (loading) {
            loadAgain = true;
            return loading;
        }
        loading = load(server).finally(() => {
            loading = null;
        });
        return loading;
    }

    /**
     * Finds one that a link leads to and the list does not have: it is new, or was done long ago.
     * False: it is gone, or not in this list. Fails when that cannot be known now.
     */
    async function look(id: string): Promise<boolean> {
        if (find(id)) return true;
        if (!server || !/^\d+$/.test(id)) return false;
        await (loading ?? refresh());
        if (find(id)) return true;
        const day = await server.dayOf(id);
        if (!day) return false;
        whole = day;
        const before = loads;
        await refresh();
        if (find(id)) return true;
        // `refresh` does not say when it failed.
        if (loads === before) throw new Error("the list was not loaded");
        return false;
    }

    function soon() {
        timer ??= setTimeout(() => {
            timer = undefined;
            void refresh();
        }, SOON_MS);
    }

    const find = (id: string) => state.todos.find((todo) => todo.id === idOf(id));

    /**
     * Tags and repeating ones are changed on the server at once, not written down to be sent
     * later: they need a connection, and nothing looks saved that was not.
     */
    function online(): TodoServer {
        if (!server || stopped) throw new ApiError("offline");
        return server;
    }

    /** Shown and kept, once the server has it. */
    async function has(change: Partial<TodoList>) {
        await took(change);
        publish();
    }

    /** A to-do, or one that still waits, can have the tag that is gone. */
    async function forgetTag(id: number) {
        const without = <T extends { tagId?: number | null }>(one: T): T =>
            one.tagId === id ? { ...one, tagId: null } : one;
        changes = new Map(
            [...changes].map(([key, change]) => [
                key,
                {
                    ...change,
                    set: without(change.set),
                    ...(change.make && { make: without(change.make) }),
                    ...(change.was && { was: without(change.was) }),
                },
            ])
        );
        await has({
            tags: truth.tags.filter((tag) => tag.id !== id),
            items: truth.items.map(without),
            repeats: truth.repeats.map(without),
        });
        await keepChanges();
    }

    return {
        get: (): TodosState => state,
        /** Also by an id that it had before. */
        find,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** The device's copy, before anything else happens. */
        async open() {
            const [list, waiting] = await Promise.all([store.mark(LIST), store.mark(CHANGES)]);
            const kept = parse<{ at: number | null; list: TodoList }>(list);
            if (kept) {
                truth = { ...truth, ...kept.list };
                asOf = kept.at;
            }
            changes = new Map((parse<Change[]>(waiting) ?? []).map((one) => [one.id, one]));
            written = changes;
            wake();
            // Without a server nothing else will come.
            publish({ status: kept ? "ready" : server ? "loading" : "failed" });
        },

        /** While the list is on a screen: it is asked for now, and when something happens. */
        watch() {
            watched += 1;
            void refresh();
            let on = true;
            return () => {
                if (on) watched -= 1;
                on = false;
            };
        },

        refresh,
        look,

        /** The person asked for another try: the screen shows that it is under way. */
        again() {
            if (state.status === "failed") publish({ status: "loading" });
            return refresh();
        },

        /**
         * Ticks one with its open parts, or opens one again. Resolves the way back, which also
         * sets the reminders that a tick takes away.
         */
        async tick(id: string, done: boolean): Promise<() => Promise<void>> {
            const todo = find(id);
            if (!todo) return async () => {};
            const parts = done
                ? state.todos.filter((one) => one.parentId === todo.id && !one.done)
                : [];
            const all = [todo, ...parts];
            const at = now();
            await act(() => {
                for (const one of all) {
                    edit(one.id, { done }, { doneAt: at, ...(done && { remindAt: undefined }) });
                }
            });
            return () =>
                act(() => {
                    for (const one of all) {
                        const set = done && one.remindAt !== null && one.remindAt > now();
                        edit(
                            idOf(one.id),
                            { done: !done },
                            { doneAt: one.doneAt ?? at, ...(set && { remindAt: one.remindAt }) }
                        );
                    }
                });
        },

        /** Writes a new one down, and says which it is. With `parentId` it is a part of that. */
        async add(todo: Pick<Todo, "title" | "day"> & Partial<Todo>): Promise<string> {
            const id = newId();
            const parentId = todo.parentId == null ? null : idOf(todo.parentId);
            const make: Todo = {
                notes: null,
                tagId: null,
                order: 0,
                app: null,
                ...todo,
                id,
                parentId,
                done: false,
                doneAt: null,
            };
            await act(() => {
                // One that waits in quick capture is sent from here now, before its part.
                if (parentId !== null && !changes.has(parentId) && !itemOf(parentId)) {
                    const whole = changeOf(parentId);
                    if (whole.make) put(whole);
                }
                put({ id, make, set: {}, tried: false });
            });
            return id;
        },

        /**
         * Other words, another day or another tag. The parts go with it. `was`: what it was on the
         * screen, for one that was deleted somewhere else while someone typed.
         */
        edit(id: string, fields: Omit<TodoFields, "done">, was?: ShownTodo): Promise<void> {
            const own = idOf(id);
            const gone = was && !find(own);
            return act(() => edit(own, fields, gone ? { was: { ...was, id: own } } : {}));
        },

        /** Null takes the reminder away. */
        remind(id: string, at: number | null): Promise<void> {
            return act(() => edit(idOf(id), {}, { remindAt: at }));
        },

        /** Deletes one with its parts. Resolves the way back, which works for a moment. */
        async remove(id: string): Promise<() => Promise<void>> {
            const own = idOf(id);
            await act(() => put({ ...changeOf(own), removeAt: now() + noticeMs() }));
            return () =>
                act(() => {
                    const change = changes.get(idOf(id));
                    if (!change) return;
                    const { removeAt: _, ...others } = change;
                    put(others);
                    tidy(others.id);
                });
        },

        /** The server did not take its text: once more. */
        async retry(id: string) {
            await act(() => put(changeOf(idOf(id))));
        },

        /** Makes a tag (`id` null) or changes one. */
        async saveTag(id: number | null, fields: Partial<TagFields>): Promise<TodoTag> {
            const from = online();
            const tag =
                id === null
                    ? await from.createTag(fields as TagFields)
                    : await from.changeTag(id, fields);
            const tags = truth.tags.some((one) => one.id === tag.id)
                ? truth.tags.map((one) => (one.id === tag.id ? tag : one))
                : [...truth.tags, tag];
            await has({ tags });
            return tag;
        },

        /** Its to-dos stay, without a tag. */
        async removeTag(id: number): Promise<void> {
            await online()
                .removeTag(id)
                .catch((error: unknown) => {
                    if (!isGoneAlready(error)) throw error;
                });
            await forgetTag(id);
        },

        /** Makes a repeating one (`id` null) or changes one. Due today, its to-do is made. */
        async saveRepeat(id: number | null, fields: Partial<RepeatFields>): Promise<void> {
            const from = online();
            const repeat =
                id === null
                    ? await from.createRepeat(fields as RepeatFields)
                    : await from.changeRepeat(id, fields);
            const repeats = truth.repeats.some((one) => one.id === repeat.id)
                ? truth.repeats.map((one) => (one.id === repeat.id ? repeat : one))
                : [repeat, ...truth.repeats];
            await has({ repeats });
            void refresh();
        },

        /** No more of them are made. The to-dos that were made stay. */
        async removeRepeat(id: number): Promise<void> {
            await online()
                .removeRepeat(id)
                .catch((error: unknown) => {
                    if (!isGoneAlready(error)) throw error;
                });
            await has({ repeats: truth.repeats.filter((one) => one.id !== id) });
        },

        /** The person has read it. */
        clearPutBack() {
            if (state.putBack !== null) publish({ putBack: null });
        },

        /** Quick capture has something else waiting. */
        captureChanged: () => publish(),

        /** What was written in quick capture is on the server now. */
        captureSaved(item: Captured, id: string) {
            // Not when it was sent from here first.
            if (item.kind !== "todo" || later.has(item.id)) return;
            const todo = itemOf(id) ?? fromCapture(item, id);
            if (item.remindAt !== null && !(id in truth.reminders)) {
                // Quick capture sets it right after this.
                truth = { ...truth, reminders: remindersWith(id, item.remindAt) };
            }
            void isMade(item.id, todo)
                .then(keepChanges)
                .catch(onError)
                .finally(() => void flush());
            publish();
            soon();
        },

        /** It is in the sheet of quick capture again, and nowhere else. */
        captureTaken(item: Captured) {
            if (item.kind !== "todo") return;
            const id = idOf(item.id);
            const change = changes.get(id);
            taken += 1;
            drop(id);
            // Sent from here, it can be on the server without quick capture knowing. Deleting one
            // that is gone does no harm.
            if (id !== item.id || change?.tried) {
                const make = change?.make ?? null;
                put({ id, make, set: {}, removeAt: now(), tried: true });
            }
            truth = { ...truth, items: without(id) };
            publish();
            void Promise.all([keepList(), keepChanges()])
                .catch(onError)
                .finally(() => void flush());
        },

        flush,

        /** `first`: what has to end before anything is asked for. */
        async onConnected(first?: Promise<unknown>) {
            clearTimeout(retry);
            retry = undefined;
            pause = FIRST_PAUSE_MS;
            publish({ offline: false });
            await first?.catch(onError);
            await flush();
            if (watched || asOf === null || now() - asOf > OLD_MS) await refresh();
        },

        onOffline() {
            publish({ offline: true, ...(state.status === "loading" && { status: "failed" }) });
        },

        onEvent(name: string, payload: unknown) {
            // Without it on a screen the list is asked for when it is opened.
            if (name !== "todo.changed" || !server || !watched) return;
            const team = (payload as { teamId?: unknown } | null)?.teamId;
            if (team === undefined || team === null || String(team) === server.teamId) soon();
        },

        stop() {
            stopped = true;
            for (const one of [timer, retry, held]) clearTimeout(one);
        },
    };
}

export type Todos = ReturnType<typeof createTodos>;
