/** One open thread: the message it is about and its replies, kept right like a chat. */
import { isMessage, isOlder, type Message, type StoreChange, type Unsent } from "./messages";
import { type Api, ApiError } from "./api";

export interface ThreadStore {
    save(message: Message): Promise<void>;
    byIds(ids: string[]): Promise<Message[]>;
    /** The replies on the device without deleted ones, newest first. */
    replies(rootId: string): Promise<Message[]>;
    /**
     * A page of older replies, all or nothing. An older copy never replaces a newer one. `wanted`
     * is asked when the write is due, after everything written before it. `last` is asked then
     * too: it names the thread when the server has nothing older than this page.
     */
    addReplies(
        wanted: () => Message[],
        last?: () => { channelId: string; rootId: string } | null
    ): Promise<void>;
    /** The server gave the thread in full, and its chat was not fetched anew since. */
    gaveAll(channelId: string, rootId: string): Promise<boolean>;
    cursor(channelId: string, timeline: "threads"): Promise<string | null>;
    unsent(): Promise<Unsent[]>;
    onChange(listener: (change: StoreChange) => void): () => void;
}

export interface ThreadState {
    root: Message | null;
    /** Newest first. */
    replies: Message[];
    unsent: Unsent[];
    /** "gone": the message was deleted, or the chat is not this person's any more. */
    status: "loading" | "ready" | "failed" | "gone";
    /** Replies the message counts that are not here. 0 once the server gave all it has. */
    missing: number;
    /** Those replies are being asked for, or could not be. */
    older: "idle" | "loading" | "failed";
    /** Everything there is was asked for, so what is not here does not come any more. */
    complete: boolean;
}

export interface ThreadOptions {
    channelId: string;
    rootId: string;
    store: ThreadStore;
    /** Null in a build with no servers. */
    api: Api | null;
    catchUp: (channelId: string) => Promise<boolean>;
    onError?: (error: unknown) => void;
}

export function createThread(options: ThreadOptions) {
    const { channelId, rootId, store, api, catchUp, onError = () => {} } = options;
    let state: ThreadState = {
        root: null,
        replies: [],
        unsent: [],
        status: "loading",
        missing: 0,
        older: "idle",
        complete: false,
    };
    const listeners = new Set<() => void>();
    const keys = new Map<string, string>();
    /** Everything new was fetched since this was opened. */
    let settled = false;
    /** The message's count was asked for, so replies that are not here are older ones. */
    let counted = false;
    /** The server has nothing older: a count that is larger is of replies it does not give. */
    let full = false;
    /** The chat's copy was replaced, so its older replies may be gone again. */
    let replaced = false;
    let filling: Promise<void> | null = null;
    /** What changed while a page was on its way: the page is older news than that. */
    const changedSince = new Set<string>();
    let closed = false;
    /** A page that was asked for before the thread was left is not listened for any more. */
    let closings = 0;
    let detach = () => {};

    function publish(change: Partial<ThreadState>) {
        if (closed) return;
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }

    let queue: Promise<unknown> = Promise.resolve();
    function next<T>(work: () => Promise<T>): Promise<T | undefined> {
        const result = queue.then(() => (closed ? undefined : work()));
        queue = result.catch(onError);
        return queue as Promise<T | undefined>;
    }

    const same = (old: Message | null | undefined, now: Message) =>
        old && JSON.stringify(old) === JSON.stringify(now) ? old : now;

    /** How many replies the message counts that are not here. */
    const uncounted = () => (Number(state.root?.replyCount ?? 0) || 0) - state.replies.length;
    /** How many of them there is a point in asking the server for. */
    const older = () => (full ? 0 : uncounted());

    async function read() {
        const [[stored], replies, unsent, known, gaveAll] = await Promise.all([
            store.byIds([rootId]),
            store.replies(rootId),
            store.unsent(),
            store.cursor(channelId, "threads"),
            store.gaveAll(channelId, rootId),
        ]);
        full = gaveAll;
        // A chat that is fetched anew can leave the message out, and it is still there.
        const root = stored ?? state.root;
        const before = new Map(state.replies.map((reply) => [reply.id, reply]));
        publish({
            root: root && same(state.root, root),
            replies: replies.map((reply) => same(before.get(reply.id), reply)),
            unsent: unsent
                .filter((one) => one.channelId === channelId && one.parentId === rootId)
                .reverse(),
            ...(root && known !== null && state.status !== "gone" && { status: "ready" as const }),
            ...(root?.deletedAt && { status: "gone" as const }),
        });
    }

    async function isAbout(ids: string[]): Promise<boolean> {
        if (ids.includes(rootId) || state.replies.some((reply) => ids.includes(reply.id))) {
            return true;
        }
        return (await store.byIds(ids)).some((row) => row.threadRootId === rootId);
    }

    function onChange(change: StoreChange) {
        if (change.kind === "forgotten") {
            if (change.channelId === channelId)
                publish({ status: "gone", root: null, replies: [] });
            return;
        }
        if (change.kind === "chat" && change.channelId !== channelId) return;
        replaced ||= change.kind === "chat";
        if (change.kind === "messages") change.ids.forEach((id) => changedSince.add(id));
        void next(async () => {
            const written =
                change.kind === "confirmed" &&
                state.unsent.some((one) => one.correlationId === change.correlationId);
            if (written) keys.set(change.id, change.correlationId);
            else if (change.kind === "messages" || change.kind === "confirmed") {
                const ids = change.kind === "messages" ? change.ids : [change.id];
                if (!(await isAbout(ids))) return;
            }
            const [root] = await store.byIds([rootId]);
            const deleted = !root && change.kind === "messages" && change.ids.includes(rootId);
            if (deleted) publish({ status: "gone" });
            else await read();
            if (change.kind === "chat" && counted) void fill();
        });
    }

    /** Asks for the replies that are not here, from the newest page backwards. */
    async function fetchOlder(from: Api) {
        const path = `/api/v3/channels/${encodeURIComponent(channelId)}/messages/older/`;
        let oldest: Message | null = null;
        try {
            while (!closed && state.status !== "gone" && older() > 0) {
                publish({ older: "loading", missing: older() });
                changedSince.clear();
                const asked = closings;
                const answer: { messages?: unknown; hasMore?: unknown } = await from.get(path, {
                    thread_root_id: rootId,
                    before: oldest?.id,
                });
                if (!Array.isArray(answer?.messages)) throw new Error("not a page of messages");
                const page = answer.messages
                    .filter(isMessage)
                    .filter((one) => one.channelId === channelId && one.threadRootId === rootId);
                // Nothing of it is kept once the thread was left or the chat is not this
                // person's, and nothing that was changed or deleted since it was asked for.
                const stale = () => replaced || asked !== closings || state.status === "gone";
                await store.addReplies(
                    () => (stale() ? [] : page.filter((one) => !changedSince.has(one.id))),
                    () => (answer.hasMore === false && !stale() ? { channelId, rootId } : null)
                );
                // The chat was fetched anew, or the thread was opened again: from the start.
                if (stale()) {
                    replaced ||= asked !== closings;
                    return;
                }
                await next(read);
                if (answer.hasMore !== true) break;
                const first: Message | null = page.reduce<Message | null>(
                    (a, b) => (a && isOlder(a, b) ? a : b),
                    null
                );
                if (!first || (oldest && !isOlder(first, oldest))) {
                    throw new Error("the page goes no further back");
                }
                oldest = first;
            }
            publish({ older: "idle", missing: 0 });
        } catch (error) {
            onError(error);
            publish({ older: "failed", missing: Math.max(0, older()) });
        }
    }

    function fill(): Promise<void> {
        if (!api) return Promise.resolve();
        filling ??= (async () => {
            do {
                replaced = false;
                await fetchOlder(api);
            } while (replaced && !closed);
        })().finally(() => (filling = null));
        return filling;
    }

    async function update() {
        const done = await catchUp(channelId);
        settled ||= done;
        await next(read);
        // Not on the device when it is older than what that has of the chat. A count that does not
        // fit is asked for too: the server lowers it without calling the message changed.
        if (api && done && state.status !== "gone" && (!state.root || uncounted() > 0)) {
            try {
                const path = `/api/v3/messages/${encodeURIComponent(rootId)}/`;
                const answer = await api.get<unknown>(path);
                if (isMessage(answer) && answer.channelId === channelId) await store.save(answer);
            } catch (error) {
                onError(error);
                if (error instanceof ApiError && error.fromApi) publish({ status: "gone" });
            }
        }
        await next(async () => {
            await read();
            publish({ missing: Math.max(0, older()) });
            if (state.status !== "loading") return;
            publish({ status: state.root && !api ? "ready" : "failed" });
        });
        counted = true;
        await fill();
        // Without an answer it is not known what else there is.
        publish({ complete: done && state.older !== "failed" });
    }

    return {
        channelId,
        get: (): ThreadState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** A sent reply stays the same row on the screen as when it was waiting. */
        keyOf: (message: Message): string => keys.get(message.id) ?? message.id,

        async open() {
            closed = false;
            detach = store.onChange(onChange);
            await next(read);
            await update();
        },

        async retry() {
            if (state.status === "failed") publish({ status: "loading" });
            if (state.older === "failed") publish({ older: "loading" });
            await update();
        },

        async onConnected() {
            const failed = state.status === "failed" || state.older === "failed";
            if (failed || !settled) await this.retry();
        },

        close() {
            closed = true;
            closings += 1;
            detach();
        },
    };
}

export type Thread = ReturnType<typeof createThread>;
