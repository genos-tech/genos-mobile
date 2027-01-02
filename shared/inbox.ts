/**
 * The person's inbox: what waits for an answer, and what happened. The device's copy is shown at
 * once. What the person does here is kept on the device first and then sent, so it also works
 * without a network; every one of these calls can be repeated without doing it twice.
 */
import { ApiError } from "./api";
import {
    canAnswer,
    type Answered,
    type Change,
    type Entry,
    type Feed,
    FeedType,
    hasOwnRoute,
    type InboxServer,
    isRequest,
    type Item,
    ItemType,
    type Notice,
    type Question,
    toFeed,
} from "./inbox-server";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export type Verdict = "approved" | "rejected";

export type Step =
    /** `all`: marked with everything else at once, which the server can take in one call. */
    | { do: "mark"; read: boolean; all?: boolean }
    /** One of the options, or the person's own words. */
    | { do: "answer"; choice?: string; text?: string }
    | { do: "decide"; verdict: Verdict }
    /** Decided; the person who asked is still to be told. */
    | { do: "tell"; verdict: Verdict; notice: Notice };

/** Something the person did here that the server has not confirmed. */
export interface Waiting {
    entry: Entry;
    step: Step;
    at: number;
    /** A verdict that was sent at least once, and perhaps arrived. */
    tried?: boolean;
    /** The server said no. It is not sent again by itself. */
    refused?: boolean;
}

export interface InboxStore {
    entries(): Promise<Entry[]>;
    /** Changes rows and marks together, so a mark never promises rows that are not there. */
    putEntries(changed: Entry[], gone: string[], marks?: Record<string, string>): Promise<void>;
    waiting(): Promise<Waiting[]>;
    putWaiting(waiting: Waiting): Promise<void>;
    removeWaiting(key: string): Promise<void>;
    /** Many at once, all of them or none. */
    changeWaiting(put: Waiting[], gone: string[]): Promise<void>;
    mark(key: string): Promise<string | null>;
    drafts(): Promise<Record<string, string>>;
    setDraft(key: string, text: string): Promise<void>;
}

/** What came of a request, shown in its place until the person has moved on. */
export type Result =
    | { is: "answered"; answer: string }
    | { is: Verdict; notTold?: boolean }
    /** Someone was faster, or this person was, on another device. */
    | { is: "already"; answer: string; by: string }
    | { is: "already-decided"; verdict: Verdict }
    /** It is no longer asked. */
    | { is: "closed" };

export interface Request {
    entry: Question | Item;
    /** What is on its way or waits for a connection. */
    waiting: Exclude<Step, { do: "mark" }> | null;
    /** The server said no; the person can try again. */
    refused: boolean;
    result: Result | null;
    /** An answer that is not sent yet, so that it can be taken back. */
    undoable: boolean;
}

export interface Activity {
    entry: Item | Feed;
    read: boolean;
}

/** The kinds of activity that the list can be narrowed to, in the order they are offered. */
export const ACTIVITY_KINDS = ["mention", "comment", "assigned", "reaction"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Null: none of them, such as a close, what an AI app did, or a reminder. */
export function kindOf(entry: Item | Feed): ActivityKind | null {
    if (entry.kind !== "feed") return null;
    const { type, meta } = entry;
    // The server tells of an assignment as a mention with a flag, and of a close as a reply.
    if (type === FeedType.assigned || meta.taskAssign === true) return "assigned";
    if (type === FeedType.mention) return "mention";
    if (type === FeedType.reply) return meta.taskClosed === true ? null : "comment";
    return type === FeedType.reaction ? "reaction" : null;
}

/** What "Mark all" did, and the way back while nothing of it has been sent. */
export interface MarkedAll {
    count: number;
    undo(): Promise<void>;
}

export interface InboxState {
    /** "ready" as soon as there is a copy to show, however old. */
    status: "loading" | "ready" | "failed";
    /** When the copy was last known to be right. */
    asOf: number | null;
    offline: boolean;
    /** Newest first. */
    requests: Request[];
    activities: Activity[];
    /** Requests this person still has to look at, and activities not seen. */
    open: number;
    unread: number;
    /** An answer being typed, by the key of its question. */
    drafts: Record<string, string>;
}

export interface InboxOptions {
    store: InboxStore;
    /** Null in a build with no servers. */
    server: InboxServer | null;
    userId: string;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const AS_OF = "inbox.as_of";
/** A new name asks for every row once more: which are hidden was not kept before. */
const ITEMS = "inbox.items_since.3";
/** The unread ones the app does not show, so that "Mark all" leaves them as they are. */
const HIDDEN = "inbox.hidden";
const FEED = "inbox.feed_since";
/** Several events often come together; one new list answers them all. */
const REFRESH_SOON_MS = 1_000;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
/** Nothing tells the app of a new question, so an open inbox asks for them, as the web does. */
const QUESTIONS_MS = 60_000;
/** As far back as the server's feed goes. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

/** The rows that the server's call for all of them takes, as genos-api lists them. */
const BULK_TYPES: number[] = [
    ItemType.notice,
    ItemType.digest,
    ItemType.reminder,
    ItemType.report,
];

const isVerdict = (status: string): status is Verdict =>
    status === "approved" || status === "rejected";

/** The server heard it and will say the same again. Anything else is worth another try. */
const isFinal = (error: unknown): boolean =>
    error instanceof ApiError &&
    // Something between the app and the server can answer 403 and 404, too.
    (error.kind === "rejected" || error.fromApi);

export function createInbox(options: InboxOptions) {
    const { store, server, userId, teamId, now = Date.now, onError = () => {} } = options;
    const rows = new Map<string, Entry>();
    const waiting = new Map<string, Waiting>();
    /** Requests that were settled while the app runs. */
    const results = new Map<string, { entry: Question | Item; result: Result }>();
    /** When a row last changed here, counted. A list that was asked for before is older. */
    const changedAt = new Map<string, number>();
    let changes = 0;
    /** Rows that differ from the device's copy, until they are written. */
    const unsaved = new Set<string>();
    const listeners = new Set<() => void>();
    let state: InboxState = {
        status: "loading",
        asOf: null,
        offline: false,
        requests: [],
        activities: [],
        open: 0,
        unread: 0,
        drafts: {},
    };
    let since: { items?: string; feed?: string } = {};
    /** Unread rows the app does not show, by id. Null: not known yet. */
    let hidden: Set<number> | null = null;
    let running: Promise<void> | null = null;
    let again = false;
    let sending: Promise<void> | null = null;
    /** Marked by "Mark all": not sent while it can still be taken back. */
    const held = new Set<string>();
    const holds = new Set<number | undefined>();
    /** Answers that can still be taken back, by key: the timer that sends each. */
    const unsent = new Map<string, number | undefined>();
    /** Something was done while the waiting ones were being sent. */
    let more = false;
    let fresh = false;
    let timer: number | undefined;
    let poll: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let stopped = false;

    /** Old enough to leave the device once it is seen. */
    const isOld = (entry: Entry): boolean => entry.at <= now() - KEEP_MS;

    /** What is worth a place on the device and in the list. */
    const isKept = (entry: Entry): boolean =>
        entry.kind === "question" ||
        (isRequest(entry)
            ? !isVerdict(entry.status)
            : !(entry as Item | Feed).read || !isOld(entry));

    function requests(): Request[] {
        const shown = new Map<string, Request>();
        for (const entry of rows.values()) {
            if (isRequest(entry)) {
                shown.set(entry.key, {
                    entry,
                    waiting: null,
                    refused: false,
                    result: null,
                    undoable: false,
                });
            }
        }
        for (const { entry, step, refused = false } of waiting.values()) {
            if (step.do === "mark" || !isRequest(entry)) continue;
            shown.set(entry.key, {
                entry,
                waiting: refused ? null : step,
                refused,
                result: null,
                undoable: unsent.has(entry.key),
            });
        }
        for (const { entry, result } of results.values()) {
            shown.set(entry.key, {
                entry,
                waiting: null,
                refused: false,
                result,
                undoable: false,
            });
        }
        return [...shown.values()].sort(newestFirst);
    }

    function activities(): Activity[] {
        const list: Activity[] = [];
        for (const entry of rows.values()) {
            if (isRequest(entry)) continue;
            const step = waiting.get(entry.key)?.step;
            list.push({ entry, read: step?.do === "mark" ? step.read : entry.read });
        }
        return list.sort(newestFirst);
    }

    /** A row that did not change stays the same object, so the screen does not draw it again. */
    function same<T extends object>(before: T[], after: T[]): T[] {
        const old = new Map(before.map((one) => [(one as { entry: Entry }).entry.key, one]));
        return after.map((one) => {
            const was = old.get((one as { entry: Entry }).entry.key);
            const equal =
                was &&
                (Object.keys(one) as (keyof T)[]).every((field) => was[field] === one[field]);
            return equal ? was : one;
        });
    }

    function publish(change: Partial<InboxState> = {}) {
        const nextRequests = same(state.requests, requests());
        const nextActivities = same(state.activities, activities());
        state = {
            ...state,
            requests: nextRequests,
            activities: nextActivities,
            open: nextRequests.filter((one) => !one.waiting && !one.result).length,
            unread: nextActivities.filter((one) => !one.read).length,
            ...change,
        };
        listeners.forEach((listener) => listener());
    }

    /** Changes the copy here and on the device. */
    async function keep(changed: Entry[], gone: string[], marks?: Record<string, string>) {
        const arrives = new Set(changed.map(({ key }) => key));
        for (const key of gone) if (!arrives.has(key) && rows.delete(key)) unsaved.add(key);
        for (const entry of changed) {
            const { key } = entry;
            if (isKept(entry)) {
                // An unchanged row keeps its identity.
                if (JSON.stringify(rows.get(key)) === JSON.stringify(entry)) continue;
                rows.set(key, entry);
                unsaved.add(key);
            } else if (rows.delete(key)) {
                unsaved.add(key);
            }
        }
        // With what could not be written before.
        const keys = [...unsaved];
        if (!keys.length && !marks) return;
        const written = keys.map((key) => rows.get(key));
        const put = written.filter((entry) => entry !== undefined);
        const drop = keys.filter((_, index) => !written[index]);
        await store.putEntries(put, drop, marks);
        keys.forEach((key, index) => {
            if (rows.get(key) === written[index]) unsaved.delete(key);
        });
    }

    const touch = (key: string) => {
        changedAt.set(key, ++changes);
        if (running) again = true;
    };
    /** Whether a row changed here after a list was asked for, at this count. */
    const isNewer = (asked: number) => (key: string) => (changedAt.get(key) ?? 0) > asked;

    // ---- what the server has -------------------------------------------------------------------

    async function apply<T extends Entry>(
        change: Change<T>,
        kind: T["kind"],
        mark: string,
        newer: (key: string) => boolean,
        extra: { gone?: string[]; changed?: Entry[] } = {}
    ): Promise<boolean> {
        const arrived = new Set(change.rows.map((entry) => entry.key));
        const missing = change.whole
            ? [...rows.values()]
                  .filter((entry) => entry.kind === kind && !arrived.has(entry.key))
                  .map((entry) => entry.key)
            : [];
        const old = now() - KEEP_MS;
        const faded = [...rows.values()]
            .filter((entry) => entry.kind === kind && entry.at < old && !isKept(entry))
            .map((entry) => entry.key);
        // What is passed over now has to come again, so the next list starts where this one did.
        const whole = !change.rows.some(({ key }) => newer(key)) && !change.gone.some(newer);
        await keep(
            [...(extra.changed ?? []), ...change.rows].filter(({ key }) => !newer(key)),
            [...change.gone, ...missing, ...faded, ...(extra.gone ?? [])].filter(
                (key) => !newer(key)
            ),
            whole ? { [mark]: change.since } : undefined
        );
        return whole;
    }

    async function syncQuestions(from: InboxServer) {
        const newer = isNewer(changes);
        const asked = await from.questions();
        if (stopped) return;
        const open = new Set(asked.map((question) => question.key));
        const gone = [...rows.values()].filter(
            (entry) => entry.kind === "question" && !open.has(entry.key)
        );
        await keep(
            asked.filter(({ key }) => !newer(key)),
            gone.map((entry) => entry.key).filter((key) => !newer(key))
        );
    }

    async function syncItems(from: InboxServer) {
        const newer = isNewer(changes);
        const change = await from.items(since.items);
        if (stopped) return;
        const next = change.whole ? new Set<number>() : hidden && new Set(hidden);
        if (next) {
            change.hidden.unread.forEach((id) => next.add(id));
            change.hidden.seen.forEach((id) => next.delete(id));
            // Before the list counts as taken in: it is not told of them again.
            const text = JSON.stringify([...next]);
            if (!hidden || text !== JSON.stringify([...hidden])) {
                await store.putEntries([], [], { [HIDDEN]: text });
            }
            hidden = next;
        }
        const whole = await apply(change, "item", ITEMS, newer);
        if (whole) since = { ...since, items: change.since };
    }

    async function syncFeed(from: InboxServer) {
        const newer = isNewer(changes);
        const change = await from.feed(since.feed);
        if (stopped) return;
        const arrived = new Set(change.rows.map((entry) => entry.key));
        const here = [...rows.values()].filter(
            (entry): entry is Feed => entry.kind === "feed" && !arrived.has(entry.key)
        );
        const ids = change.ids && new Set(change.ids);
        const unread = change.unread && new Set(change.unread);
        const whole = await apply(change, "feed", FEED, newer, {
            gone: ids ? here.filter(({ key }) => !ids.has(key)).map(({ key }) => key) : [],
            changed: unread
                ? here
                      .filter(({ key, read }) => read === unread.has(key))
                      .map((entry) => ({ ...entry, read: !entry.read }))
                : [],
        });
        if (whole) since = { ...since, feed: change.since };
    }

    async function fetchAll(from: InboxServer) {
        do {
            again = false;
            // First what was done here, so the lists already have it. They come without it, too.
            const [sent] = await Promise.allSettled([flush()]);
            const lists = await Promise.allSettled([
                syncQuestions(from),
                syncItems(from),
                syncFeed(from),
            ]);
            if (stopped) return;
            const failed = [...lists, sent].find((one) => one.status === "rejected");
            if (failed) {
                // What did arrive is shown already.
                publish();
                throw failed.reason;
            }
            const asOf = now();
            await store.putEntries([], [], { [AS_OF]: String(asOf) });
            await forgetRefused();
            fresh = true;
            publish({ status: "ready", asOf });
        } while (again && !stopped);
        pause = FIRST_PAUSE_MS;
    }

    /** What the server refused, and does not ask for any more. */
    async function forgetRefused() {
        for (const { entry, refused } of waiting.values()) {
            if (!refused || rows.has(entry.key)) continue;
            waiting.delete(entry.key);
            await store.removeWaiting(entry.key);
        }
    }

    function refresh(): Promise<void> {
        clearTimeout(timer);
        timer = undefined;
        if (!server || stopped) return Promise.resolve();
        if (running) {
            again = true;
            return running;
        }
        running = fetchAll(server)
            .catch((error: unknown) => {
                onError(error);
                if (state.status === "loading") publish({ status: "failed" });
                retryLater();
            })
            .finally(() => (running = null));
        return running;
    }

    function later(ms: number) {
        if (timer !== undefined || stopped || !server) return;
        timer = setTimeout(() => {
            timer = undefined;
            void refresh();
        }, ms);
    }

    function retryLater() {
        later(pause);
        pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    }

    const refreshSoon = () => {
        if (running) again = true;
        else later(REFRESH_SOON_MS);
    };

    // ---- what the person does ------------------------------------------------------------------

    /** Sends an answer that could still be taken back. */
    function release(key: string) {
        if (!unsent.has(key)) return;
        clearTimeout(unsent.get(key));
        unsent.delete(key);
        held.delete(key);
        publish();
        void send();
    }

    /** Kept on the device before anything else happens with it. `hold`: not sent yet. */
    async function wait(entry: Entry, step: Step, hold = false) {
        const next: Waiting = { entry, step, at: now() };
        const before = waiting.get(entry.key);
        const wasHeld = held.delete(entry.key);
        if (hold) held.add(entry.key);
        waiting.set(entry.key, next);
        touch(entry.key);
        publish();
        try {
            await store.putWaiting(next);
        } catch (error) {
            // Never shown as done when it would be gone after a restart.
            if (waiting.get(entry.key) === next) {
                if (before) waiting.set(entry.key, before);
                else waiting.delete(entry.key);
                if (wasHeld) held.add(entry.key);
                else held.delete(entry.key);
                publish();
            }
            throw error;
        }
        void send();
    }

    async function change(one: Waiting, next: Waiting | null) {
        // Something newer was done with it meanwhile: that is sent next.
        if (waiting.get(one.entry.key) !== one) return false;
        if (next) {
            waiting.set(one.entry.key, next);
            await store.putWaiting(next);
        } else {
            waiting.delete(one.entry.key);
            await store.removeWaiting(one.entry.key);
        }
        return true;
    }

    /** It is settled: the row leaves the device, and its result takes its place on the screen. */
    async function settle(one: Waiting, result: Result) {
        const entry = one.entry as Question | Item;
        touch(entry.key);
        results.set(entry.key, { entry, result });
        await change(one, null);
        await keep([], [entry.key]);
        publish();
    }

    async function refuse(one: Waiting) {
        await change(one, { ...one, refused: true });
        publish();
    }

    async function sendMark(from: InboxServer, one: Waiting, read: boolean) {
        const { entry } = one;
        if (entry.kind === "item") await from.markItem(entry, read);
        else if (entry.kind === "feed") {
            await (read ? from.markFeed([entry.id]) : from.unmarkFeed(entry.id));
        }
        await marked(one, read);
    }

    async function marked(one: Waiting, read: boolean) {
        const { key } = one.entry;
        touch(key);
        // Something newer was done with it while this was sent: that says what the row is.
        if (waiting.get(key) !== one) return;
        // An old one that was taken back may have left in the meantime.
        const gone = !read && isOld(one.entry) ? one.entry : undefined;
        const row = rows.get(key) ?? gone;
        if (row && row.kind !== "question") await keep([{ ...row, read }], []);
        await change(one, null);
    }

    async function sendAnswer(from: InboxServer, one: Waiting, step: Step & { do: "answer" }) {
        const question = one.entry as Question;
        const mine = step.choice ?? step.text ?? "";
        try {
            await from.answer(question, step);
        } catch (error) {
            if (!isFinal(error)) throw error;
            const outcome = await from.outcome(question);
            if (outcome.is === "open") return refuse(one);
            if (outcome.is === "closed") return settle(one, outcome);
            // The first try may have arrived although its answer was lost.
            if (outcome.answer !== mine) {
                return settle(one, { is: "already", answer: outcome.answer, by: outcome.by });
            }
        }
        await settle(one, { is: "answered", answer: mine });
        await saveDraft(question.key, "");
    }

    async function sendVerdict(from: InboxServer, asked: Waiting, verdict: Verdict) {
        const item = asked.entry as Item;
        // Known on the device before it is sent: the app can end before the answer is here.
        const one: Waiting = asked.tried ? asked : { ...asked, tried: true };
        if (one !== asked && !(await change(asked, one))) return;
        let answered: Answered;
        try {
            answered = await (verdict === "approved" ? from.approve(item) : from.reject(item));
        } catch (error) {
            if (!isFinal(error)) throw error;
            // Answered somewhere else, withdrawn, or not allowed: the item itself says which.
            const { rows: found } = await from.items();
            const row = found.find((other) => other.id === item.id);
            if (row && isVerdict(row.status)) {
                const same = asked.tried && row.status === verdict;
                // Where the server does everything, a repeat of this person's answer is theirs.
                if (same && hasOwnRoute(item)) return settle(one, { is: verdict });
                // Some approvals are refused the second time, also after a lost answer.
                const notice = same && verdict === "approved" ? from.approvalNotice(item) : null;
                if (notice) return tell(one, verdict, notice);
                return settle(one, { is: "already-decided", verdict: row.status });
            }
            return row ? refuse(one) : settle(one, { is: "closed" });
        }
        // After a lost answer the server says "before", and the person may not know yet.
        if (!answered.notice || !(answered.now || asked.tried)) {
            return settle(one, { is: verdict });
        }
        return tell(one, verdict, answered.notice);

        async function tell(done: Waiting, was: Verdict, notice: Notice) {
            const next: Waiting = { ...done, step: { do: "tell", verdict: was, notice } };
            await change(done, next);
            await sendNotice(from, next, was, notice);
        }
    }

    async function sendNotice(from: InboxServer, one: Waiting, verdict: Verdict, notice: Notice) {
        let notTold = false;
        try {
            await from.tell(notice);
        } catch (error) {
            if (!isFinal(error)) throw error;
            onError(error);
            notTold = true;
        }
        await settle(one, { is: verdict, ...(notTold && { notTold }) });
    }

    async function perform(from: InboxServer, one: Waiting) {
        const { step } = one;
        switch (step.do) {
            case "mark":
                return sendMark(from, one, step.read).catch((error: unknown) => {
                    if (!isFinal(error)) throw error;
                    // It is gone on the server: the next list says so.
                    refreshSoon();
                    return change(one, null).then(() => {});
                });
            case "answer":
                return sendAnswer(from, one, step);
            case "decide":
                return sendVerdict(from, one, step.verdict);
            case "tell":
                return sendNotice(from, one, step.verdict, step.notice);
        }
    }

    async function sendAll(from: InboxServer) {
        do {
            more = false;
            let failure: unknown = null;
            /** Marks that the server could not take together: they wait for the next try. */
            const later = new Set<string>();
            /** One call for many. Refused because of one of them: then each on its own, below. */
            const together = async (group: Waiting[], call: () => Promise<unknown>) => {
                try {
                    await call();
                } catch (error) {
                    if (isFinal(error)) return;
                    if (!(error instanceof ApiError) || error.kind !== "server") throw error;
                    // What else waits, such as an answer, still goes.
                    failure ??= error;
                    for (const { entry } of group) later.add(entry.key);
                    return;
                }
                for (const one of group) await marked(one, true);
            };
            // "Mark all" of the inbox's own rows is one call, too: everything up to the newest.
            const own = [...waiting.values()].filter(
                ({ entry, step, refused }) =>
                    entry.kind === "item" &&
                    BULK_TYPES.includes(entry.type) &&
                    step.do === "mark" &&
                    step.all &&
                    !refused &&
                    !held.has(entry.key)
            );
            // That call takes every row up to an id, so not past one that is hidden here, or one
            // that is to stay new, such as by "Unread" right after "Mark all"; those above it go
            // one by one. All of them do while it is not known which are hidden.
            const idOf = ({ entry }: Waiting) => (entry as Item).id;
            const staysNew = [...rows.values()].flatMap((entry) =>
                entry.kind === "item" &&
                BULK_TYPES.includes(entry.type) &&
                !entry.read &&
                !waiting.has(entry.key)
                    ? entry.id
                    : []
            );
            const first = hidden ? Math.min(...hidden, ...staysNew) : -Infinity;
            const bulk = own.filter((one) => idOf(one) < first);
            if (bulk.length > 1) {
                const newest = Math.max(...bulk.map(idOf));
                await together(bulk, () => from.markItemsRead(newest));
            }
            // A day of mentions, ticked off without a network, is one call.
            const seen = [...waiting.values()].filter(
                ({ entry, step }) =>
                    entry.kind === "feed" &&
                    step.do === "mark" &&
                    step.read &&
                    !held.has(entry.key)
            );
            if (seen.length > 1) {
                const ids = seen.map(({ entry }) => (entry as Feed).id);
                await together(seen, () => from.markFeed(ids));
            }
            for (const key of [...waiting.keys()]) {
                const one = waiting.get(key);
                if (!one || one.refused || held.has(key) || later.has(key)) continue;
                if (stopped) return;
                try {
                    await perform(from, one);
                } catch (error) {
                    failure ??= error;
                    // One that the server cannot deal with now does not hold up the others.
                    if (!(error instanceof ApiError) || error.kind !== "server") break;
                }
            }
            publish();
            if (failure !== null) throw failure;
        } while (more && !stopped);
    }

    /** Sends what waits. Rejects when the server cannot be reached. */
    function flush(): Promise<void> {
        if (!server || stopped || !waiting.size) return Promise.resolve();
        if (sending) {
            more = true;
            return sending;
        }
        sending = sendAll(server).finally(() => (sending = null));
        return sending;
    }

    /** An answer being typed is kept like any other text. */
    async function saveDraft(key: string, text: string) {
        if ((state.drafts[key] ?? "") === text) return;
        const { [key]: _, ...others } = state.drafts;
        publish({ drafts: text ? { ...others, [key]: text } : others });
        await store.setDraft(key, text).catch(onError);
    }

    const send = () =>
        flush().catch((error: unknown) => {
            onError(error);
            if (!running) retryLater();
        });

    const requestOf = (key: string): Question | Item | null => {
        const one = state.requests.find((request) => request.entry.key === key);
        return one && !one.waiting && !one.result ? one.entry : null;
    };

    // ---- live ----------------------------------------------------------------------------------

    const isMine = (event: Record<string, unknown>) =>
        typeof event.teamId !== "string" || event.teamId === teamId;

    /** Nothing of a deleted message stays readable. */
    async function blank(ids: unknown[]) {
        const changed = [...rows.values()].flatMap((entry): Entry[] =>
            entry.kind === "feed" && entry.message && ids.includes(entry.message.id)
                ? [{ ...entry, message: { ...entry.message, body: [], text: "" } }]
                : []
        );
        if (!changed.length) return;
        changed.forEach(({ key }) => touch(key));
        const saved = keep(changed, []);
        publish();
        await saved;
    }

    function onEvent(name: string, payload: unknown) {
        const event = (payload ?? {}) as Record<string, unknown>;
        switch (name) {
            case "activity.created": {
                if (!isMine(event)) return;
                const entry = toFeed(event);
                if (!entry || rows.has(entry.key)) return;
                touch(entry.key);
                const saved = keep([entry], []);
                publish();
                void saved.catch(onError);
                // A question to this person arrives as a mention of them.
                return refreshSoon();
            }
            case "inbox.changed":
                if (isMine(event)) refreshSoon();
                return;
            case "activity.read_changed": {
                // Done, or not done, on another device. Also the echo of what was done here, which
                // is why the list is asked only when a row says otherwise.
                if (!Array.isArray(event.activityIds)) return;
                const news = event.activityIds.some((id) => {
                    const here = state.activities.find((one) => one.entry.key === `feed:${id}`);
                    return here?.read !== event.isRead;
                });
                if (news) refreshSoon();
                return;
            }
            case "message.deleted":
                return void blank([event.id]).catch(onError);
            case "messages.deleted":
                if (Array.isArray(event.messageIds)) void blank(event.messageIds).catch(onError);
                return;
            case "read.advanced": {
                // Reading a chat ticks off what it holds.
                const here = state.activities.some(
                    ({ entry, read }) =>
                        !read && entry.kind === "feed" && entry.chatId === event.channelId
                );
                if (here) refreshSoon();
                return;
            }
            case "channel.member_removed":
                if (event.userId === userId) refreshSoon();
                return;
            case "membership.removed":
                refreshSoon();
        }
    }

    return {
        get: (): InboxState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** The device's copy, before anything else happens. */
        async open() {
            const [entries, kept, asOf, items, feed, drafts, unseen] = await Promise.all([
                store.entries(),
                store.waiting(),
                store.mark(AS_OF),
                store.mark(ITEMS),
                store.mark(FEED),
                store.drafts(),
                store.mark(HIDDEN),
            ]);
            hidden = unseen ? new Set(JSON.parse(unseen) as number[]) : null;
            entries.forEach((entry) => rows.set(entry.key, entry));
            kept.forEach((one) => waiting.set(one.entry.key, one));
            since = { items: items ?? undefined, feed: feed ?? undefined };
            publish({
                status: asOf !== null || !server ? "ready" : "loading",
                asOf: Number(asOf) || null,
                drafts,
            });
        },

        refresh,
        onEvent,

        /** The person asked for another try: the screen shows that it is under way. */
        retry() {
            if (state.status === "failed") publish({ status: "loading" });
            return refresh();
        },

        /** Seen and done with, or not after all. */
        async mark(key: string, read: boolean) {
            const activity = state.activities.find((one) => one.entry.key === key);
            if (!activity || activity.read === read) return;
            await wait(activity.entry, { do: "mark", read });
        },

        /** Takes a "Done" back. What has not been sent yet is replaced by this. */
        async takeBack(entry: Item | Feed) {
            // An old one leaves the device when it is done. A newer one that is not there was
            // taken away by the server, and stays away.
            if (!rows.has(entry.key) && isOld(entry)) await keep([{ ...entry, read: false }], []);
            await wait(entry, { do: "mark", read: false });
        },

        /**
         * Marks every activity that was not seen, or those of them that `only` picks. Nothing of
         * it is sent for `holdMs`, so that it can be taken back exactly; a start of the app before
         * that sends it. Null: there was none to mark.
         */
        async markAll(
            holdMs: number,
            only?: (entry: Item | Feed) => boolean
        ): Promise<MarkedAll | null> {
            const unseen = state.activities.filter(
                (one) => !one.read && (!only || only(one.entry))
            );
            if (!unseen.length) return null;
            const marks: Waiting[] = unseen.map(({ entry }) => ({
                entry,
                // Only with everything may the server be told "all up to here".
                step: { do: "mark", read: true, ...(!only && { all: true }) },
                at: now(),
            }));
            const before = new Map(marks.map(({ entry }) => [entry.key, waiting.get(entry.key)]));
            for (const mark of marks) {
                held.add(mark.entry.key);
                waiting.set(mark.entry.key, mark);
                touch(mark.entry.key);
            }
            publish();

            /** Those that nothing newer was done with. */
            const still = () => marks.filter((mark) => waiting.get(mark.entry.key) === mark);
            /** Puts back what was there, and returns what that means for the device. */
            const restore = (these: Waiting[]) => {
                const put: Waiting[] = [];
                const gone: string[] = [];
                for (const { entry } of these) {
                    const was = before.get(entry.key);
                    held.delete(entry.key);
                    touch(entry.key);
                    if (was) {
                        waiting.set(entry.key, was);
                        put.push(was);
                    } else {
                        waiting.delete(entry.key);
                        gone.push(entry.key);
                    }
                }
                publish();
                return [put, gone] as const;
            };

            try {
                await store.changeWaiting(marks, []);
            } catch (error) {
                restore(still());
                throw error;
            }
            let sent = false;
            const timer = setTimeout(() => {
                holds.delete(timer);
                sent = true;
                still().forEach(({ entry }) => held.delete(entry.key));
                void send();
            }, holdMs);
            holds.add(timer);
            return {
                count: marks.length,
                async undo() {
                    if (sent) return;
                    clearTimeout(timer);
                    holds.delete(timer);
                    const [put, gone] = restore(still());
                    await store.changeWaiting(put, gone);
                    // What waited before, such as a "Done" taken back, goes now.
                    if (put.length) void send();
                },
            };
        },

        /**
         * With `holdMs` nothing is sent for that long, so that it can be taken back: the server
         * keeps an answer for good. A start of the app before that sends it.
         */
        async answer(key: string, answer: { choice: string } | { text: string }, holdMs = 0) {
            const entry = requestOf(key);
            if (entry?.kind !== "question") return;
            if (holdMs) {
                clearTimeout(unsent.get(key));
                unsent.set(
                    key,
                    setTimeout(() => release(key), holdMs)
                );
            }
            try {
                await wait(entry, { do: "answer", ...answer }, holdMs > 0);
            } catch (error) {
                // What waited before this, if anything, is sent.
                release(key);
                throw error;
            }
        },

        /** Takes an answer back that is not sent yet. */
        async takeAnswerBack(key: string) {
            if (!unsent.has(key)) return;
            clearTimeout(unsent.get(key));
            // Still held, so that nothing sends it while the device forgets it.
            unsent.delete(key);
            try {
                await store.removeWaiting(key);
            } catch (error) {
                // It would be sent at the next start: then rather now, where it can be seen.
                held.delete(key);
                publish();
                void send();
                throw error;
            }
            held.delete(key);
            waiting.delete(key);
            touch(key);
            publish();
        },

        /**
         * The app is being left, and may not wake for a long time, or signed out of: what is held
         * goes now. Resolves when that was tried.
         */
        releaseAnswers(): Promise<void> {
            if (!unsent.size) return Promise.resolve();
            [...unsent.keys()].forEach(release);
            return flush().catch(onError);
        },

        async decide(key: string, verdict: Verdict) {
            const entry = requestOf(key);
            if (entry && canAnswer(entry)) await wait(entry, { do: "decide", verdict });
        },

        saveDraft,

        /** The person has seen what came of their answers. */
        tidy() {
            if (!results.size) return;
            results.clear();
            publish();
        },

        /** While the inbox is on the screen. */
        watch() {
            void refresh();
            let watched = true;
            const ask = () => {
                if (!watched || stopped) return;
                poll = setTimeout(() => {
                    if (!server) return;
                    const asked = running ? Promise.resolve() : syncQuestions(server);
                    void asked.then(() => publish(), onError).finally(ask);
                }, QUESTIONS_MS);
            };
            clearTimeout(poll);
            ask();
            return () => {
                watched = false;
                clearTimeout(poll);
            };
        },

        /** The live connection is up. What happened before that is in the new lists. */
        onConnected() {
            fresh = false;
            pause = FIRST_PAUSE_MS;
            publish({ offline: false });
            return refresh();
        },

        /** The connection ended. Up to now the copy was right, if this connection made it so. */
        onDropped() {
            if (fresh && !stopped) {
                const asOf = now();
                publish({ asOf });
                void store.putEntries([], [], { [AS_OF]: String(asOf) }).catch(onError);
            }
            fresh = false;
        },

        /** There has been no connection for a while. */
        onOffline() {
            publish({
                offline: true,
                ...(state.status === "loading" && !running ? { status: "failed" } : {}),
            });
        },

        stop() {
            stopped = true;
            clearTimeout(timer);
            clearTimeout(poll);
            holds.forEach(clearTimeout);
            unsent.forEach(clearTimeout);
            timer = poll = undefined;
        },
    };
}

const newestFirst = (a: { entry: Entry }, b: { entry: Entry }) =>
    b.entry.at - a.entry.at || (a.entry.key < b.entry.key ? -1 : 1);

export type Inbox = ReturnType<typeof createInbox>;
