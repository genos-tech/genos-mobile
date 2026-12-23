/**
 * Keeps the device's copy of chats right: what is sent live is saved, what was missed is fetched,
 * and what was written here is sent until the server has it.
 */
import { type Api, ApiError } from "./api";
import { type ChatStore, type Delta, isMessage, type Timeline, type Unsent } from "./messages";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

const PATHS: Record<Timeline, string> = { main: "messages", threads: "threads" };
/** Fetch a little before the last answer: clocks and slow writes. Repeats merge away. */
const OVERLAP_MS = 5_000;
/** Codes of an answer that will not change if the same thing is sent again. */
const FINAL_CODES = ["VALIDATION_FAILED", "FORBIDDEN", "NOT_FOUND"];
/** 4xx answers about the whole connection, not one message: sign-in to renew, too slow, too many. */
const CONNECTION_STATUSES = ["401", "408", "429"];
/** The pauses before a message the server failed on is sent again: doubled, up to the longest. */
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

type Ack = {
    ok?: boolean;
    code?: string;
    message?: string;
    data?: unknown;
    /** On a failed API call: whether genos-api wrote the answer. An older genos-sockets says nothing. */
    api_refusal?: boolean;
};

/** genos-sockets answers an API refusal as `BACKEND_ERROR` with "<status>: <why>". */
function statusOf(ack: Ack): string {
    if (ack.code !== "BACKEND_ERROR") return "";
    return /^(\d{3}):/.exec(ack.message ?? "")?.[1] ?? "";
}

/**
 * A 403 or 404 that something between genos-sockets and genos-api wrote. Like a 5xx, it says
 * nothing about the message.
 */
function isFromElsewhere(ack: Ack): boolean {
    return ack.api_refusal === false && ["403", "404"].includes(statusOf(ack));
}

function isFinal(ack: Ack): boolean {
    if (!ack.code) return false;
    if (FINAL_CODES.includes(ack.code)) return true;
    const status = statusOf(ack);
    return (
        status.startsWith("4") && !CONNECTION_STATUSES.includes(status) && !isFromElsewhere(ack)
    );
}

function isAboutConnection(ack: Ack): boolean {
    return ack.code === "UNAUTHENTICATED" || CONNECTION_STATUSES.includes(statusOf(ack));
}

export interface SyncOptions {
    store: ChatStore;
    api: Api;
    send: (name: string, payload: unknown) => Promise<unknown>;
    userId: string;
    newId: () => string;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function createSync(options: SyncOptions) {
    const { store, api, send, userId, newId, now = Date.now, onError = () => {} } = options;
    const running = new Map<string, Promise<void>>();
    const again = new Set<string>();
    let flushing: Promise<void> | null = null;
    let retry: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let stopped = false;

    async function fetchTimeline(channelId: string, timeline: Timeline) {
        const cursor = await store.cursor(channelId, timeline);
        const since = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : undefined;
        const delta = await api.get<Delta>(
            `/api/v3/channels/${encodeURIComponent(channelId)}/${PATHS[timeline]}/`,
            { since }
        );
        await store.applyDelta(channelId, timeline, delta);
    }

    async function fetchBoth(channelId: string) {
        try {
            do {
                again.delete(channelId);
                await fetchTimeline(channelId, "main");
                await fetchTimeline(channelId, "threads");
                // A change that came in while fetching may not be in the answer.
            } while (again.has(channelId));
        } catch (error) {
            // No longer a member, or the chat is gone: its copy goes too. Only on the API's own
            // word: something in between can answer 403 or 404 as well.
            if (error instanceof ApiError && error.fromApi) await store.forget(channelId);
            else onError(error);
        }
    }

    function catchUp(channelId: string): Promise<void> {
        const current = running.get(channelId);
        if (current) {
            again.add(channelId);
            return current;
        }
        const run = fetchBoth(channelId).finally(() => running.delete(channelId));
        running.set(channelId, run);
        return run;
    }

    function retryLater() {
        if (retry !== undefined || stopped) return;
        retry = setTimeout(() => {
            retry = undefined;
            void flush();
        }, pause);
        pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    }

    function cancelRetry() {
        clearTimeout(retry);
        retry = undefined;
    }

    /**
     * Sends what waits, oldest first. Without an answer, or with one about the whole connection,
     * it stops. A message the server failed on, or that was refused by something other than the
     * API, holds back only its own chat, so the order there stays, and is tried again later.
     */
    async function sendWaiting() {
        const tried = new Set<string>();
        const held = new Set<string>();
        for (;;) {
            const next = (await store.unsent()).find(
                (u) => !u.failed && !held.has(u.channelId) && !tried.has(u.correlationId)
            );
            if (!next) break;
            tried.add(next.correlationId);
            const ack = (await send("message.send", {
                correlation_id: next.correlationId,
                channel_id: next.channelId,
                body: next.body,
                body_text: next.bodyText,
                ...(next.parentId ? { parent_id: next.parentId } : {}),
            })) as Ack | null;
            if (ack?.ok && isMessage(ack.data)) {
                await store.save(ack.data);
                await store.removeUnsent(next.correlationId);
            } else if (ack && isFinal(ack)) {
                await store.failUnsent(next.correlationId);
            } else if (!ack || isAboutConnection(ack)) {
                // One held back now or by an earlier pass still has to be tried again.
                if (held.size || pause > FIRST_PAUSE_MS) retryLater();
                return;
            } else {
                held.add(next.channelId);
            }
        }
        if (held.size) return retryLater();
        cancelRetry();
        pause = FIRST_PAUSE_MS;
    }

    function flush(): Promise<void> {
        flushing ??= sendWaiting()
            .catch(onError)
            .finally(() => {
                flushing = null;
            });
        return flushing;
    }

    return {
        catchUp,
        flush,

        /** At sign-out: nothing is sent again by itself after this. */
        stop() {
            stopped = true;
            cancelRetry();
        },

        /** Kept on the device first, so it is not lost whatever happens next. */
        async write(message: Pick<Unsent, "channelId" | "body" | "bodyText" | "parentId">) {
            await store.addUnsent({
                ...message,
                correlationId: newId(),
                createdAt: now(),
                failed: false,
            });
            await flush();
        },

        /** What waits goes first: a fetched copy does not say which waiting message it was. */
        async onConnected() {
            await flush();
            for (const channelId of await store.channels()) await catchUp(channelId);
        },

        async onEvent(name: string, payload: unknown) {
            const event = (payload ?? {}) as Record<string, unknown>;
            const channelId = typeof event.channelId === "string" ? event.channelId : null;
            if (name === "message.created" || name === "message.updated") {
                if (!isMessage(event)) return;
                const { correlation_id: correlationId, ...message } = event as typeof event & {
                    correlation_id?: unknown;
                };
                await store.save(message as typeof event);
                if (typeof correlationId === "string") await store.removeUnsent(correlationId);
            } else if (name === "channel.member_removed") {
                if (channelId && event.userId === userId) await store.forget(channelId);
            } else if (name === "membership.removed") {
                // Removed by someone else, or a chat deleted: its copy goes at once.
                for (const channel of list(event.channels)) {
                    const id = (channel as { id?: unknown } | null)?.id;
                    if (typeof id === "string") await store.forget(id);
                }
            } else if (name === "messages.deleted") {
                await store.remove(list(event.messageIds).filter((id) => typeof id === "string"));
            } else if (name === "message.reply_count_changed") {
                const { id, replyCount } = event;
                if (typeof id === "string" && typeof replyCount === "number") {
                    await store.patch(id, { replyCount });
                }
            } else if (channelId && /^(message\.deleted|reaction\.)/.test(name)) {
                await catchUp(channelId);
            }
        },
    };
}
