/**
 * Tells the server how far the person has read. Kept on the device until the server has it, so a
 * chat read without a connection is not unread again afterwards.
 */
import { inMainTimeline, isOlder, type Message } from "./messages";
import { isFinal } from "./sync";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

const WAITING = "reads.waiting";
const LAST = "reads.last";
/** Scrolling passes many messages; the last one says it all. As on the web. */
const PAUSE_MS = 500;
const MOST_REFUSALS = 3;

export interface ReadsOptions {
    store: {
        mark(key: string): Promise<string | null>;
        setMark(key: string, value: string): Promise<void>;
        /** How many messages of others came after this one, or null when some may be missing here. */
        unreadAfter(
            channelId: string,
            messageId: string,
            userId: string,
            latest: number
        ): Promise<{ unread: number } | null>;
    };
    userId: string;
    send: (
        name: string,
        payload: unknown
    ) => Promise<{ ok?: boolean; code?: string; message?: string } | null>;
    onError?: (error: unknown) => void;
}

export function createReads({ store, userId, send, onError = () => {} }: ReadsOptions) {
    /** The message a chat was read up to, by chat, or by "chat/message" for a thread. */
    let waiting: Record<string, string> = {};
    const newest = new Map<string, Message>();
    /** The id of the last message read in each chat, also after a restart. */
    let last: Record<string, string> = {};
    /** One's own newest message in a chat, until it is known whether others wrote before it. */
    const own = new Map<string, Message>();
    const refused = new Map<string, number>();
    let sending: Promise<void> | null = null;
    let timer: number | undefined;
    let stopped = false;
    /** Something was read while the last answer was on its way. */
    let again = false;

    const keep = async () => {
        await store.setMark(WAITING, JSON.stringify(waiting));
        await store.setMark(LAST, JSON.stringify(last));
    };

    async function sendAll() {
        again = false;
        await keep();
        for (const [place, messageId] of Object.entries(waiting)) {
            const [channelId, rootId = null] = place.split("/");
            const answer = await send("read.advance", {
                channel_id: channelId,
                last_read_message_id: messageId,
                thread_root_id: rootId,
            });
            // No answer: all of it waits for the next connection.
            if (!answer) break;
            if (!answer.ok) {
                // A server in trouble gets better; it is asked again with the next list.
                if (!isFinal(answer)) continue;
                const times = (refused.get(place) ?? 0) + 1;
                refused.set(place, times);
                // Refused again and again, such as in a chat that is gone.
                if (times < MOST_REFUSALS) continue;
            }
            refused.delete(place);
            if (waiting[place] === messageId) delete waiting[place];
        }
        await keep();
    }

    function flush(): Promise<void> {
        clearTimeout(timer);
        timer = undefined;
        if (sending) {
            again = true;
            return sending;
        }
        sending = (async () => {
            do await sendAll();
            while (again);
        })()
            .catch(onError)
            .finally(() => {
                sending = null;
            });
        return sending;
    }

    /** Whether this is further than before. */
    function seen(message: Message, threadRootId?: string): boolean {
        const { channelId } = message;
        const place = threadRootId ? `${channelId}/${threadRootId}` : channelId;
        const before = newest.get(place);
        if (before && !isOlder(before, message)) return false;
        newest.set(place, message);
        waiting[place] = message.id;
        if (!threadRootId) last[channelId] = message.id;
        if (timer === undefined && !stopped) timer = setTimeout(() => void flush(), PAUSE_MS);
        return true;
    }

    /**
     * One's own message is read too, or the server counts it as unread. Not when someone else
     * wrote in between: that one was not seen. As long as a message may be missing here, it waits.
     */
    async function settleOwn(channelId: string) {
        const message = own.get(channelId);
        const from = last[channelId];
        if (!message || !from || typeof message.seq !== "number") return;
        const after = await store.unreadAfter(channelId, from, userId, message.seq);
        if (!after || own.get(channelId) !== message) return;
        own.delete(channelId);
        if (!after.unread) seen(message);
    }

    return {
        async open() {
            try {
                const read = async (key: string) =>
                    JSON.parse((await store.mark(key)) ?? "{}") as Record<string, string>;
                waiting = { ...(await read(WAITING)), ...waiting };
                last = { ...(await read(LAST)), ...last };
            } catch (error) {
                onError(error);
            }
        },

        seen,

        /** The person's own message is on the server, perhaps long after they left the chat. */
        async wrote(message: Message) {
            const { channelId } = message;
            const before = own.get(channelId);
            if (!inMainTimeline(message) || (before && !isOlder(before, message))) return;
            own.set(channelId, message);
            await settleOwn(channelId).catch(onError);
        },

        /** The device has every message of this chat now. */
        caughtUp: (channelId: string) => settleOwn(channelId).catch(onError),

        flush,

        /** On the device at least, for whoever sends it later. */
        keep: () => keep().catch(onError),

        stop() {
            stopped = true;
            clearTimeout(timer);
            timer = undefined;
        },
    };
}

export type Reads = ReturnType<typeof createReads>;
