/**
 * Keeps the device's copy of chats right: what is sent live is saved, what was missed is fetched,
 * and what was written here is sent until the server has it.
 */
import { type Api, ApiError } from "./api";
import { type ChatStore, type Delta, isMessage, type Timeline, type Unsent } from "./messages";

const PATHS: Record<Timeline, string> = { main: "messages", threads: "threads" };
/** Fetch a little before the last answer: clocks and slow writes. Repeats merge away. */
const OVERLAP_MS = 5_000;
/** Codes of an answer that will not change if the same thing is sent again. */
const FINAL_CODES = ["VALIDATION_FAILED", "FORBIDDEN", "NOT_FOUND"];
/** 4xx answers that can go better later: sign-in to renew, too slow, too many. */
const PASSING_STATUSES = ["401", "408", "429"];

type Ack = { ok?: boolean; code?: string; message?: string; data?: unknown };

/** genos-sockets answers an API refusal as `BACKEND_ERROR` with "<status>: <why>". */
function isFinal(ack: Ack): boolean {
    if (!ack.code) return false;
    if (FINAL_CODES.includes(ack.code)) return true;
    const status = /^(4\d\d):/.exec(ack.message ?? "")?.[1];
    return ack.code === "BACKEND_ERROR" && !!status && !PASSING_STATUSES.includes(status);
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
            const kind = error instanceof ApiError ? error.kind : null;
            // No longer a member, or the chat is gone: its copy goes too.
            if (kind === "forbidden" || kind === "not-found") await store.forget(channelId);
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

    /** Sends what waits, oldest first, and stops at the first one that cannot be sent now. */
    async function sendWaiting() {
        const tried = new Set<string>();
        for (;;) {
            const next = (await store.unsent()).find(
                (u) => !u.failed && !tried.has(u.correlationId)
            );
            if (!next) return;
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
            } else {
                return;
            }
        }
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
