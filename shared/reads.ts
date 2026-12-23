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
    const refused = new Map<string, number>();
    let sending: Promise<void> | null = null;
    let timer: number | undefined;
    let stopped = false;
    /** Something was read while the last answer was on its way. */
    let again = false;

    const keep = () => store.setMark(WAITING, JSON.stringify(waiting));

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
        if (timer === undefined && !stopped) timer = setTimeout(() => void flush(), PAUSE_MS);
        return true;
    }

    return {
        async open() {
            try {
                const kept: unknown = JSON.parse((await store.mark(WAITING)) ?? "{}");
                waiting = { ...(kept as Record<string, string>), ...waiting };
            } catch (error) {
                onError(error);
            }
        },

        seen,

        /**
         * A message written here has reached the server. It may be sent long after the person left
         * the chat; without this the server counts it as unread. Not when someone else wrote in
         * between: that one was not seen.
         */
        async wrote(message: Message) {
            const last = newest.get(message.channelId);
            if (!last || !inMainTimeline(message) || typeof message.seq !== "number") return;
            const after = await store
                .unreadAfter(message.channelId, last.id, userId, message.seq)
                .catch(onError);
            if (after && !after.unread) seen(message);
        },

        flush,

        stop() {
            stopped = true;
            clearTimeout(timer);
            timer = undefined;
        },
    };
}

export type Reads = ReturnType<typeof createReads>;
