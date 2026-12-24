/**
 * The messages a person flagged for later, and when they want to be reminded of one. Only they see
 * these. The server tells the ids alone, so the messages come from the device where it has them,
 * else one by one from the server. Those are kept apart from the chats, which must have no gaps.
 */
import { type Outcome, outcomeOf } from "./actions";
import { type Api, ApiError } from "./api";
import { createTurns } from "./in-turn";
import { isMessage, type Message, type StoreChange } from "./messages";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export interface Flag {
    id: string;
    messageId: string;
    tsCreated: string;
    /** Set when the person marked it done. */
    completedAt?: string | null;
}

export interface FlagStore {
    byIds(ids: string[]): Promise<Message[]>;
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
    onChange(listener: (change: StoreChange) => void): () => void;
}

export interface FlagsState {
    /** By message. Also those that were marked done since the app started. */
    flags: ReadonlyMap<string, Flag>;
    /** By message, in milliseconds. */
    reminders: ReadonlyMap<string, number>;
    /** The flagged messages that are here. */
    messages: ReadonlyMap<string, Message>;
    /** Flagged and not done, newest first, without those whose message is gone. */
    open: string[];
    /** "ready" as soon as there is a copy to show, however old. */
    status: "loading" | "ready" | "failed";
}

/** "unsure": it was sent, and no answer came. */
export type RemindOutcome = Outcome | "unsure";

export interface FlagsOptions {
    store: FlagStore;
    /** Null in a build with no servers. */
    api: Api | null;
    /** The live connection: null when there is none, or no answer came. */
    send: (name: string, payload: unknown) => Promise<unknown>;
    connected: () => boolean;
    /** The chats of the open team. The server tells the flags of all the person's teams. */
    chats: {
        get(): { status: string; chats: { id: string }[] };
        subscribe(listener: () => void): () => void;
    };
    now?: () => number;
    onError?: (error: unknown) => void;
}

const FLAGS = "flags.open";
const REMINDERS = "flags.reminders";
const MESSAGES = "flags.messages";
const GONE = "flags.gone";
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;
const SOON_MS = 1_000;
/** A timer cannot wait longer than about 24 days. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

const isFlag = (value: unknown): value is Flag => {
    const flag = value as Partial<Flag> | null;
    return typeof flag?.id === "string" && typeof flag.messageId === "string";
};

const listOf = (value: unknown): unknown[] => {
    if (!Array.isArray(value)) throw new Error("not a list");
    return value;
};

function stored(text: string | null): unknown[] {
    try {
        const value: unknown = JSON.parse(text ?? "[]");
        return Array.isArray(value) ? value : [];
    } catch {
        return [];
    }
}

function reminderOf(value: unknown): [string, number] | null {
    const { messageId, remindAt } = (value ?? {}) as Record<string, unknown>;
    const at = typeof remindAt === "string" ? Date.parse(remindAt) : NaN;
    return typeof messageId === "string" && at ? [messageId, at] : null;
}

const path = (messageId: string, rest = "") =>
    `/api/v3/messages/${encodeURIComponent(messageId)}/${rest}`;

export function createFlags(options: FlagsOptions) {
    const { store, api, send, connected, chats, now = Date.now, onError = () => {} } = options;
    const listeners = new Set<() => void>();
    const inTurn = createTurns();
    const flags = new Map<string, Flag>();
    const reminders = new Map<string, number>();
    const messages = new Map<string, Message>();
    /** Deleted, or no longer open to this person, as the server said last. */
    const gone = new Set<string>();
    /** To be asked for again. What is known of them stays until then. */
    const recheck = new Set<string>();
    /** Not in the store, so they are kept here. */
    const apart = new Set<string>();
    let state: FlagsState = {
        flags: new Map(),
        reminders: new Map(),
        messages: new Map(),
        open: [],
        status: "loading",
    };
    /** Counts what happened here: an answer that was asked for before it can be older. */
    let changes = 0;
    let stopped = false;
    let reading: Promise<void> | null = null;
    let again = false;
    let looking: Promise<void> | null = null;
    let lookAgain = false;
    let retry: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let passes: number | undefined;

    const isOpen = (id: string) => {
        const flag = flags.get(id);
        return !!flag && !flag.completedAt;
    };

    function publish(status: FlagsState["status"] = state.status) {
        clearTimeout(passes);
        for (const [id, at] of reminders) if (at <= now()) reminders.delete(id);
        const next = Math.min(...reminders.values());
        if (!stopped && Number.isFinite(next)) {
            // Its time has come: nothing is set any more.
            const wait = Math.min(next - now() + 1, LONGEST_TIMER_MS);
            passes = setTimeout(() => publish(), wait);
        }
        const { status: list, chats: ours } = chats.get();
        const here = list === "ready" ? new Set(ours.map(({ id }) => id)) : null;
        /** Of this team, as far as is known. */
        const isOurs = (message: Message | undefined) =>
            !here || !message || here.has(message.channelId);
        state = {
            flags: new Map(flags),
            reminders: new Map(reminders),
            messages: new Map(messages),
            open: [...flags.values()]
                .filter(({ messageId: id }) => isOpen(id) && !gone.has(id))
                .filter(({ messageId: id }) => !messages.get(id)?.deletedAt)
                .filter(({ messageId: id }) => isOurs(messages.get(id)))
                .sort((a, b) => (Date.parse(b.tsCreated) || 0) - (Date.parse(a.tsCreated) || 0))
                .map(({ messageId }) => messageId),
            status,
        };
        listeners.forEach((listener) => listener());
    }

    function keep() {
        const open = [...flags.values()].filter(({ messageId }) => isOpen(messageId));
        const times = [...reminders].map(([messageId, at]) => ({
            messageId,
            remindAt: new Date(at).toISOString(),
        }));
        const others = [...messages.values()].filter(({ id }) => apart.has(id) && isOpen(id));
        for (const [key, value] of [
            [FLAGS, open],
            [REMINDERS, times],
            [MESSAGES, others],
            [GONE, [...gone].filter(isOpen)],
        ] as const) {
            void store.setMark(key, JSON.stringify(value)).catch(onError);
        }
    }

    function found(message: Message) {
        messages.set(message.id, message);
        apart.delete(message.id);
        gone.delete(message.id);
        recheck.delete(message.id);
    }

    /** Finds the messages of the flags: on the device, else on the server. */
    async function lookOnce() {
        const isWanted = (id: string) =>
            flags.has(id) && (recheck.has(id) || (!messages.has(id) && !gone.has(id)));
        const wanted = [...flags.keys()].filter(isWanted);
        if (!wanted.length) return;
        for (const message of await store.byIds(wanted)) found(message);
        publish();
        if (!api) return;
        let problem: unknown = null;
        for (const id of wanted) {
            if (stopped) return;
            if (!isWanted(id)) continue;
            try {
                const message = await api.get<unknown>(path(id));
                if (!isMessage(message)) throw new Error("not a message");
                found(message);
                apart.add(id);
            } catch (error) {
                if (error instanceof ApiError && error.kind === "offline") throw error;
                // Only on the API's own word: something in between can answer 403 or 404 as well.
                if (!(error instanceof ApiError && error.fromApi)) {
                    // The others may still come.
                    problem ??= error;
                    continue;
                }
                gone.add(id);
                recheck.delete(id);
            }
            publish();
            keep();
        }
        if (problem) throw problem;
    }

    function look(): Promise<void> {
        lookAgain = true;
        looking ??= (async () => {
            while (lookAgain && !stopped) {
                lookAgain = false;
                await lookOnce();
            }
        })().finally(() => {
            looking = null;
        });
        return looking;
    }
    const lookLater = () => void look().catch(onError);

    async function readOnce(from: Api) {
        for (;;) {
            const before = changes;
            const mine = await from.get<{ flags?: unknown } | null>("/api/v3/flags/", {
                status: "active",
            });
            const set = await from.get<{ reminders?: unknown } | null>("/api/v3/reminders/");
            if (stopped) return;
            if (changes !== before) continue;
            const open = listOf(mine?.flags).filter(isFlag);
            const times = listOf(set?.reminders).map(reminderOf);
            // What was marked done here stays known, so that it can be taken back.
            for (const id of [...flags.keys()]) if (isOpen(id)) flags.delete(id);
            for (const flag of open) flags.set(flag.messageId, flag);
            reminders.clear();
            for (const one of times) if (one) reminders.set(...one);
            break;
        }
        // The person may be able to read them again.
        for (const id of gone) recheck.add(id);
        publish("ready");
        keep();
        await look();
    }

    /** Until it is done. What the device has stays in view meanwhile. */
    function read(): Promise<void> {
        clearTimeout(retry);
        retry = undefined;
        if (!api || stopped) return Promise.resolve();
        if (reading) {
            again = true;
            return reading;
        }
        reading = (async () => {
            do {
                again = false;
                await readOnce(api);
            } while (again && !stopped);
            pause = FIRST_PAUSE_MS;
        })()
            .catch((error: unknown) => {
                onError(error);
                if (state.status === "loading") publish("failed");
                later(pause);
                pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
            })
            .finally(() => {
                reading = null;
            });
        return reading;
    }

    function later(ms: number) {
        if (retry !== undefined || stopped) return;
        retry = setTimeout(() => void read(), ms);
    }

    function put(messageId: string, flag: Flag | null) {
        if (flag) flags.set(messageId, flag);
        else flags.delete(messageId);
        // The server does the same: there is nothing left to remind of.
        if (!flag || flag.completedAt) reminders.delete(messageId);
        changes += 1;
        publish();
        keep();
        if (flag) lookLater();
    }

    /** Shown at once, and taken back when the server did not do it. */
    function change(
        messageId: string,
        name: string,
        next: (before: Flag | undefined) => Flag | null
    ): Promise<Outcome> {
        return inTurn(messageId, async () => {
            if (!connected()) return "offline";
            const before = flags.get(messageId);
            const reminder = reminders.get(messageId);
            const wanted = next(before);
            put(messageId, wanted);
            const ack = await send(name, { message_id: messageId });
            const outcome = outcomeOf(ack);
            const { data } = (ack ?? {}) as { data?: unknown };
            if (outcome === "done") {
                // Again: an answer from before it may have come in between.
                put(messageId, wanted && isFlag(data) ? data : wanted);
                return outcome;
            }
            put(messageId, before ?? null);
            if (reminder !== undefined) {
                reminders.set(messageId, reminder);
                publish();
                keep();
            }
            // Without an answer it is not known what the server did.
            if (outcome === "offline") void read();
            return outcome;
        });
    }

    const flagged = (messageId: string, before?: Flag): Flag => ({
        id: before?.id ?? `mine-${messageId}`,
        messageId,
        tsCreated: before?.tsCreated ?? new Date(now()).toISOString(),
        completedAt: null,
    });

    /** Not shown before the server has it: it can refuse the time. */
    function ask(messageId: string, work: (from: Api) => Promise<void>): Promise<RemindOutcome> {
        return inTurn(messageId, async () => {
            if (!api || !connected()) return "offline";
            try {
                await work(api);
                return "done";
            } catch (error) {
                onError(error);
                const problem = error instanceof ApiError ? error : null;
                if (problem?.unsent || problem?.kind === "signed-out") return "offline";
                if (problem && !["offline", "server"].includes(problem.kind)) return "refused";
                void read();
                return "unsure";
            }
        });
    }

    async function openCopy() {
        const [open, times, others, lost] = await Promise.all(
            [FLAGS, REMINDERS, MESSAGES, GONE].map((key) => store.mark(key))
        );
        for (const id of stored(lost ?? null)) if (typeof id === "string") gone.add(id);
        for (const flag of stored(open ?? null)) if (isFlag(flag)) flags.set(flag.messageId, flag);
        for (const one of stored(times ?? null).map(reminderOf)) if (one) reminders.set(...one);
        for (const message of stored(others ?? null)) {
            if (!isMessage(message)) continue;
            messages.set(message.id, message);
            apart.add(message.id);
        }
        for (const message of await store.byIds([...flags.keys()])) found(message);
        // Without servers nothing more will come.
        publish(open !== null || !api ? "ready" : "loading");
    }

    async function changed(change: StoreChange) {
        if (change.kind === "unsent" || !flags.size) return;
        const ids = [...flags.keys()].filter((id) =>
            change.kind === "messages"
                ? change.ids.includes(id)
                : change.kind === "forgotten"
                  ? messages.get(id)?.channelId === change.channelId
                  : change.kind === "chat"
        );
        if (!ids.length) return;
        const there = await store.byIds(ids);
        there.forEach(found);
        const here = new Set(there.map(({ id }) => id));
        for (const id of ids) {
            if (here.has(id)) continue;
            if (change.kind === "chat") {
                // The chat was loaded anew without it: it may have been changed or deleted.
                if (messages.get(id)?.channelId !== change.channelId) continue;
                apart.add(id);
                recheck.add(id);
                continue;
            }
            // It left the device. The server knows whether this person can still read it.
            messages.delete(id);
            apart.delete(id);
        }
        publish();
        keep();
        await look();
    }
    let chatIds = "";
    const listening = [
        store.onChange((one) => void changed(one).catch(onError)),
        chats.subscribe(() => {
            const ids = chats.get().chats.map(({ id }) => id);
            const next = `${chats.get().status} ${ids.sort().join()}`;
            if (next === chatIds) return;
            chatIds = next;
            publish();
        }),
    ];

    return {
        get: (): FlagsState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** The device's copy, before anything else happens. */
        open: openCopy,

        refresh: read,

        /** After a failure, on the person's word. */
        retry() {
            if (state.status === "failed") publish("loading");
            return read();
        },

        /** Also reopens one that was done. */
        flag: (messageId: string) =>
            change(messageId, "flag.add", (before) => flagged(messageId, before)),

        unflag: (messageId: string) => change(messageId, "flag.remove", () => null),

        complete: (messageId: string) =>
            change(messageId, "flag.complete", (before) => ({
                ...flagged(messageId, before),
                completedAt: new Date(now()).toISOString(),
            })),

        reopen: (messageId: string) =>
            change(messageId, "flag.uncomplete", (before) => flagged(messageId, before)),

        /** Takes the place of an earlier one. The server also flags the message. */
        remind: (messageId: string, at: number) =>
            ask(messageId, async (from) => {
                const answer = await from.post<{ reminder?: unknown; flag?: unknown } | null>(
                    path(messageId, "reminder/"),
                    { remindAt: new Date(at).toISOString() }
                );
                const wasOpen = isOpen(messageId);
                reminders.set(messageId, reminderOf(answer?.reminder)?.[1] ?? at);
                put(
                    messageId,
                    isFlag(answer?.flag) ? answer.flag : flagged(messageId, flags.get(messageId))
                );
                // The person's other devices hear of the flag only this way.
                if (!wasOpen) void send("flag.add", { message_id: messageId }).catch(onError);
            }),

        /** The flag stays. */
        cancelReminder: (messageId: string) =>
            ask(messageId, async (from) => {
                await from.delete(path(messageId, "reminder/"));
                reminders.delete(messageId);
                changes += 1;
                publish();
                keep();
            }),

        onEvent(name: string, payload: unknown) {
            const { flag, messageId } = (payload ?? {}) as Record<string, unknown>;
            if (name === "flag.removed" && typeof messageId === "string") put(messageId, null);
            if (!["flag.added", "flag.completed", "flag.uncompleted"].includes(name)) return;
            if (!isFlag(flag)) return;
            put(flag.messageId, flag);
            // Reminders are not announced, and setting one flags the message.
            if (name === "flag.added") later(SOON_MS);
        },

        onConnected() {
            pause = FIRST_PAUSE_MS;
            return read();
        },

        /** With no copy, there is nothing to show until there is a connection. */
        onOffline() {
            if (state.status === "loading") publish("failed");
        },

        stop() {
            stopped = true;
            clearTimeout(retry);
            clearTimeout(passes);
            listening.forEach((stop) => stop());
        },
    };
}

export type Flags = ReturnType<typeof createFlags>;

/** Where the app shows a message: in its thread for a reply, else in its chat. */
export function messageRoute(message: Message) {
    const { channelId, id, isThreadReply, threadRootId } = message;
    return isThreadReply && typeof threadRootId === "string"
        ? (`/chat/${channelId}/thread/${threadRootId}?messageId=${id}` as const)
        : (`/chat/${channelId}?messageId=${id}` as const);
}
