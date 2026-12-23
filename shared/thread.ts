/** One open thread: the message it is about and its replies, kept right like a chat. */
import { isMessage, type Message, type StoreChange, type Unsent } from "./messages";
import { type Api, ApiError } from "./api";

export interface ThreadStore {
    save(message: Message): Promise<void>;
    byIds(ids: string[]): Promise<Message[]>;
    /** The replies on the device without deleted ones, newest first. */
    replies(rootId: string): Promise<Message[]>;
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
    /** Replies the server has and gives no way to ask for: it sends the newest ones only. */
    missing: number;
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
    };
    const listeners = new Set<() => void>();
    const keys = new Map<string, string>();
    /** Everything new was fetched since this was opened. */
    let settled = false;
    let closed = false;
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

    async function read() {
        const [[stored], replies, unsent, known] = await Promise.all([
            store.byIds([rootId]),
            store.replies(rootId),
            store.unsent(),
            store.cursor(channelId, "threads"),
        ]);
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
        });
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
            publish({ missing: Math.max(0, uncounted()) });
            if (state.status !== "loading") return;
            publish({ status: state.root && !api ? "ready" : "failed" });
        });
    }

    return {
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
            await update();
        },

        async onConnected() {
            if (state.status === "failed" || !settled) await this.retry();
        },

        close() {
            closed = true;
            detach();
        },
    };
}

export type Thread = ReturnType<typeof createThread>;
