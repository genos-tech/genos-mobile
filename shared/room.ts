/**
 * One open chat: the part of its main timeline that is on the screen. The device's copy is read
 * page by page, and the server is asked for what is older than that. A change on the device
 * replaces only the messages it is about, so everything else keeps its identity and is not drawn
 * again.
 */
import type { Api } from "./api";
import {
    inMainTimeline,
    isMessage,
    isOlder,
    type Message,
    type RoomStore,
    type StoreChange,
    type ThreadSummary,
    type Unsent,
} from "./messages";

const PAGE = 40;
/** The server counts unread messages to 100, so from there the place is not known. */
const TOO_MANY_UNREAD = 100;

export interface RoomState {
    /** Newest first, without a gap. */
    messages: Message[];
    /** Written here and not confirmed yet, newest first. */
    unsent: Unsent[];
    /** "gone": the chat does not exist for this person. */
    status: "loading" | "ready" | "failed" | "gone";
    older: "more" | "loading" | "failed" | "end";
    /** The first message that was unread when the chat was opened. */
    newFrom: string | null;
    /** Who answered, by message. */
    threads: Record<string, ThreadSummary>;
    /** Messages with a reply from here that could not be sent. */
    failedIn: string[];
}

export interface RoomOptions {
    channelId: string;
    store: RoomStore;
    /** Null in a build with no servers. */
    api: Api | null;
    /** Fetches what is new in the chat. Whether that worked. */
    catchUp: (channelId: string) => Promise<boolean>;
    userId: string;
    /**
     * How many messages were unread when the chat was opened, up to its newest one then, and the
     * place of the last one read, where the server says it. Null when the list does not have the
     * chat.
     */
    unread: {
        count: number;
        upTo: Pick<Message, "tsSent" | "id"> | null;
        readSeq?: number | null;
    } | null;
    onError?: (error: unknown) => void;
}

export function createRoom(options: RoomOptions) {
    const { channelId, store, api, catchUp, userId, unread, onError = () => {} } = options;
    let state: RoomState = {
        messages: [],
        unsent: [],
        status: "loading",
        older: "more",
        newFrom: null,
        threads: {},
        failedIn: [],
    };
    const listeners = new Set<() => void>();
    /** A sent message stays the same row on the screen as when it was waiting. */
    const keys = new Map<string, string>();
    /** It is not known yet where the unread messages start. */
    let looking =
        unread !== null && (unread.readSeq !== undefined || unread.count < TOO_MANY_UNREAD);
    /** Everything new was fetched, so there is no gap to count over. */
    let settled = false;
    let closed = false;
    let detach = () => {};

    function publish(change: Partial<RoomState>) {
        if (closed) return;
        state = { ...state, ...change };
        if (settled && looking) {
            const first = firstNew();
            looking = first === undefined;
            state.newFrom = first ?? null;
        }
        listeners.forEach((listener) => listener());
    }

    /** Undefined when that is further back than what is loaded. */
    function firstNew(): string | null | undefined {
        const { count, upTo, readSeq } = unread!;
        // The read position says it. With nothing unread, only what came since is new.
        const after = readSeq !== undefined && count > 0 ? (readSeq ?? 0) : null;
        let left = count;
        let first: string | null = null;
        for (const message of state.messages) {
            // Someone who wrote here had read what was before it.
            if ((message.sender as { userId?: string } | null)?.userId === userId) return first;
            if (after !== null) {
                if (Number(message.seq) <= after) return first;
            } else if (upTo && !isOlder(upTo, message)) {
                // What came after the count is new as well.
                if (left === 0) return first;
                left -= 1;
            }
            first = message.id;
        }
        return left === 0 || state.older === "end" ? first : undefined;
    }

    /** One change at a time, in the order they happened. */
    let queue: Promise<unknown> = Promise.resolve();
    function next<T>(work: () => Promise<T>): Promise<T | undefined> {
        const result = queue.then(() => (closed ? undefined : work()));
        queue = result.catch(onError);
        return queue as Promise<T | undefined>;
    }

    async function readUnsent(): Promise<Pick<RoomState, "unsent" | "failedIn">> {
        const here = (await store.unsent()).filter((one) => one.channelId === channelId);
        return {
            unsent: here.filter((one) => !one.parentId).reverse(),
            failedIn: here.flatMap((one) => (one.parentId && one.failed ? one.parentId : [])),
        };
    }

    const same = (a: Message | undefined, b: Message) =>
        a !== undefined && JSON.stringify(a) === JSON.stringify(b);

    /** The summaries with these messages read again. The others, and equal ones, stay the same. */
    async function threadsWith(messages: Message[], roots: Iterable<string> = []) {
        const answered = messages.filter((m) => Number(m.replyCount) > 0).map((m) => m.id);
        const ids = [...new Set([...answered, ...roots])];
        if (!ids.length) return state.threads;
        const found = await store.threads(ids);
        const changed = ids.filter(
            (id) => JSON.stringify(found[id]) !== JSON.stringify(state.threads[id])
        );
        if (!changed.length) return state.threads;
        const threads = { ...state.threads };
        for (const id of changed) {
            if (found[id]) threads[id] = found[id];
            else delete threads[id];
        }
        return threads;
    }

    async function readAll() {
        const [messages, known] = await Promise.all([
            store.page(channelId, null, Math.max(PAGE, state.messages.length)),
            store.cursor(channelId, "main"),
        ]);
        const before = new Map(state.messages.map((message) => [message.id, message]));
        publish({
            threads: await threadsWith(messages),
            messages: messages.map((message) => {
                const old = before.get(message.id);
                return old && same(old, message) ? old : message;
            }),
            older: "more",
            ...(known !== null && { status: "ready" as const }),
        });
    }

    async function readSome(ids: string[]): Promise<Pick<RoomState, "messages" | "threads">> {
        const rows = new Map((await store.byIds(ids)).map((row) => [row.id, row]));
        const about = new Set(ids);
        const known = new Map(
            state.messages.filter((m) => about.has(m.id)).map((message) => [message.id, message])
        );
        const oldest = state.messages.at(-1);
        const shown = [...rows.values()].filter(
            (row) =>
                row.channelId === channelId &&
                inMainTimeline(row) &&
                !row.deletedAt &&
                // What is older than the loaded part comes with its page.
                (known.has(row.id) || !oldest || state.older === "end" || isOlder(oldest, row))
        );
        const unchanged =
            shown.length === known.size && shown.every((row) => same(known.get(row.id), row));
        const roots = [...rows.values()].flatMap((row) =>
            row.channelId === channelId && typeof row.threadRootId === "string"
                ? row.threadRootId
                : []
        );
        const threads = await threadsWith(shown, roots);
        if (unchanged) return { messages: state.messages, threads };
        const messages = state.messages.filter((message) => !known.has(message.id));
        for (const row of shown) {
            // Nearly always at the start, where the newest are.
            const at = messages.findIndex((message) => isOlder(message, row));
            messages.splice(at < 0 ? messages.length : at, 0, row);
        }
        return { messages, threads };
    }

    async function apply(change: StoreChange) {
        switch (change.kind) {
            case "messages": {
                const read = await readSome(change.ids);
                if (read.messages !== state.messages || read.threads !== state.threads) {
                    publish(read);
                }
                return;
            }
            case "confirmed": {
                if (state.unsent.some((u) => u.correlationId === change.correlationId)) {
                    keys.set(change.id, change.correlationId);
                }
                const read = await readSome([change.id]);
                publish({ ...read, ...(await readUnsent()) });
                return;
            }
            case "unsent":
                return publish(await readUnsent());
            case "chat":
                if (change.channelId === channelId) await readAll();
                return;
            case "forgotten":
                if (change.channelId === channelId) publish({ messages: [], status: "gone" });
        }
    }

    /** Asks for what is new. It says when that failed only if there is nothing else to show. */
    async function update() {
        const done = await catchUp(channelId);
        await next(async () => {
            settled ||= done;
            if (state.status === "loading") {
                const known = await store.cursor(channelId, "main");
                publish({ status: known !== null || (done && !api) ? "ready" : "failed" });
            } else {
                publish({});
            }
        });
    }

    async function fetchOlder(from: Api): Promise<boolean> {
        const { id, end } = await store.oldest(channelId);
        if (end || !id) return false;
        const answer = await from.get<{ messages?: unknown; hasMore?: unknown }>(
            `/api/v3/channels/${encodeURIComponent(channelId)}/messages/older/`,
            { before: id }
        );
        if (!Array.isArray(answer?.messages)) throw new Error("not a page of messages");
        const messages = answer.messages.filter(isMessage);
        await store.addOlder(channelId, id, messages, answer.hasMore !== true);
        return true;
    }

    const readOlder = () =>
        next(async () => {
            const page = await store.page(channelId, state.messages.at(-1) ?? null, PAGE);
            if (page.length) {
                const threads = await threadsWith(page);
                publish({ messages: [...state.messages, ...page], older: "more", threads });
            }
            return page.length > 0;
        });

    return {
        channelId,
        get: (): RoomState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        keyOf: (message: Message): string => keys.get(message.id) ?? message.id,

        async open() {
            closed = false;
            detach = store.onChange((change) => void next(() => apply(change)));
            await next(async () => {
                publish(await readUnsent());
                await readAll();
            });
            await update();
        },

        /** Another try after a failure. */
        async retry() {
            if (state.status === "failed") publish({ status: "loading" });
            await update();
        },

        /** The connection is back: what failed without it is tried again. */
        async onConnected() {
            if (state.older === "failed") publish({ older: "more" });
            if (state.status === "failed" || !settled) await this.retry();
        },

        async loadOlder() {
            if (state.older === "loading" || state.older === "end") return;
            if (state.status !== "ready") return;
            publish({ older: "loading" });
            try {
                if (await readOlder()) return;
                const asked = api ? await fetchOlder(api) : false;
                if (asked && (await readOlder())) return;
                const { end } = await store.oldest(channelId);
                publish({ older: end || !asked ? "end" : "more" });
            } catch (error) {
                onError(error);
                publish({ older: "failed" });
            }
        },

        close() {
            closed = true;
            detach();
        },
    };
}

export type Room = ReturnType<typeof createRoom>;
