/**
 * Keeps the device's copy of chats right: what is sent live is saved, what was missed is fetched,
 * and what was written here is sent until the server has it.
 */
import { type Refusal, refusalFrom } from "./refusal";
import { type Api, ApiError } from "./api";
import { chatMarks } from "./chat-profile";
import { createTurns } from "./in-turn";
import { isReaction, type ReactionChange } from "./reactions";
import {
    type Attachment,
    type ChatStore,
    type Delta,
    inMainTimeline,
    isMessage,
    type Message,
    type Timeline,
    type Unsent,
} from "./messages";
import { type Uploaded, withFiles } from "./outgoing";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** The server's time of the last round that brought every chat up to date. */
const ROUND = "sync.round";
/**
 * When every chat was last asked, changed or not. Once a day: history that only grew too old for
 * the plan is no change, and leaves the device with an answer about its chat.
 */
const FULL_ROUND = "sync.full_round";
const FULL_ROUND_MS = 24 * 60 * 60_000;
const PATHS: Record<Timeline, string> = { main: "messages", threads: "threads" };
/** Fetch a little before the last answer: clocks and slow writes. Repeats merge away. */
const OVERLAP_MS = 5_000;
/** Codes of an answer that will not change if the same thing is sent again. */
const FINAL_CODES = ["VALIDATION_FAILED", "FORBIDDEN", "NOT_FOUND"];
/** 4xx answers about the whole connection, not one message: sign-in to renew, too slow, too many. */
const CONNECTION_STATUSES = ["401", "408", "429"];
/** The pauses before a message held back with its chat is sent again: doubled, up to the longest. */
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

type Ack = {
    ok?: boolean;
    code?: string;
    message?: string;
    data?: unknown;
    /** On a 403 or 404: whether genos-api wrote the answer. An older genos-sockets does not say. */
    api_refusal?: boolean;
    /** Why the content filter did not take the text. */
    refusal?: unknown;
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
    /** Sends one file of a message. Left out: a message with files waits. */
    upload?: (file: Attachment, channelId: string) => Promise<Uploaded>;
    /** The chats to bring up to date before the others after a break, in this order. */
    first?: () => string[];
    /**
     * Whether a chat is the open team's. The connection brings the news of every team, and the
     * device keeps each team's apart. Left out: every chat is.
     */
    here?: (channelId: string) => boolean;
    /** A message of this person is on the server and in the store. */
    onOwn?: (message: Message) => void;
    /** The content filter did not take a waiting message or one of its files. It stays, as failed. */
    onRefused?: (message: Unsent, refusal: Refusal) => void;
    /** The device has everything of this chat, as far as it goes back. */
    onCaughtUp?: (channelId: string) => void;
    /** A message that was just sent names people who cannot read it, so they were not told. */
    onNotNotified?: (report: unknown) => void;
    onError?: (error: unknown) => void;
}

/** What a live reaction event says, or null when it says nothing usable. */
function reactionOf(name: string, event: Record<string, unknown>): ReactionChange | null {
    const { reaction, userId, emoji } = event;
    if (name === "reaction.added") return isReaction(reaction) ? { kind: "add", reaction } : null;
    const usable = typeof userId === "string" && typeof emoji === "string";
    return usable ? { kind: "remove", userId, emoji } : null;
}

const filesToSend = ({ attachments = [] }: Unsent) => attachments.filter((file) => !file.url);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Those named in `first` go first, in that order, each once. The others keep their order. */
function inOrder(channels: string[], first: string[]): string[] {
    const rest = new Set(channels);
    const ahead = first.filter((id) => rest.delete(id));
    return [...ahead, ...rest];
}

export function createSync(options: SyncOptions) {
    const { store, api, send, userId, newId, now = Date.now, onError = () => {} } = options;
    const { onOwn = () => {}, onCaughtUp = () => {}, upload, first = () => [] } = options;
    const { onNotNotified = () => {}, onRefused = () => {}, here = () => true } = options;
    /** Chats whose news was not kept: should one be this team's after all, it has a gap. */
    const passed = new Set<string>();
    const running = new Map<string, Promise<boolean>>();
    const again = new Set<string>();
    /** Chats whose copy has everything, as far as was heard since the last connection. */
    const current = new Set<string>();
    const arrivals = createTurns();
    let flushing: Promise<void> | null = null;
    let retry: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let uploading: Promise<void> | null = null;
    let uploadAgain = false;
    /** Messages whose files wait for the next try. */
    const resting = new Set<string>();
    let uploadRetry: number | undefined;
    let uploadPause = FIRST_PAUSE_MS;
    let round: Promise<void> | null = null;
    let roundAgain = false;
    let nextRound: number | undefined;
    let roundPause = FIRST_PAUSE_MS;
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

    /** Whether the chat is up to date now. */
    async function fetchBoth(channelId: string): Promise<boolean> {
        try {
            do {
                again.delete(channelId);
                await fetchTimeline(channelId, "main").catch((error: unknown) => {
                    current.delete(channelId);
                    throw error;
                });
                current.add(channelId);
                await fetchTimeline(channelId, "threads");
                // A change that came in while fetching may not be in the answer.
            } while (again.has(channelId));
            onCaughtUp(channelId);
            return true;
        } catch (error) {
            // No longer a member, or the chat is gone: its copy goes too. Only on the API's own
            // word: something in between can answer 403 or 404 as well.
            if (error instanceof ApiError && error.fromApi) {
                await store.forget(channelId);
                return true;
            }
            onError(error);
            return false;
        }
    }

    function catchUp(channelId: string): Promise<boolean> {
        const current = running.get(channelId);
        if (current) {
            again.add(channelId);
            return current;
        }
        const run = fetchBoth(channelId).finally(() => running.delete(channelId));
        running.set(channelId, run);
        return run;
    }

    /**
     * Which chats have anything new since the last full round, asked in one call instead of two
     * per chat. `known` is null when the server cannot tell: then every chat is asked.
     */
    async function whatChanged() {
        const last = await store.mark(ROUND);
        const since = last ? new Date(Date.parse(last) - OVERLAP_MS).toISOString() : undefined;
        const answer = await api
            .get<Record<string, unknown>>("/api/v3/channels/changed/", { since })
            .catch((error: unknown): Record<string, unknown> => {
                // A server from before this question.
                if (error instanceof ApiError && error.kind === "not-found") return {};
                throw error;
            });
        const tells = answer.all === false && Array.isArray(answer.known_ids);
        return {
            changed: new Set(list(answer.channel_ids)),
            known: tells ? new Set(list(answer.known_ids)) : null,
            time: typeof answer.server_time === "string" ? answer.server_time : null,
        };
    }

    async function catchUpAll() {
        do {
            roundAgain = false;
            const { changed, known, time } = await whatChanged();
            const started = now();
            const full = started - Number(await store.mark(FULL_ROUND)) >= FULL_ROUND_MS;
            let complete = true;
            for (const channelId of inOrder(await store.channels(), first())) {
                if (stopped) return;
                const unchanged = !full && known?.has(channelId) && !changed.has(channelId);
                // One that was never fetched has a gap, whatever the server says.
                if (unchanged && (await store.cursor(channelId, "threads"))) {
                    current.add(channelId);
                    continue;
                }
                complete = (await catchUp(channelId)) && complete;
            }
            if (!complete) throw new Error("some chats are not up to date");
            if (time) await store.setMark(ROUND, time);
            if (full || !known) await store.setMark(FULL_ROUND, String(started));
        } while (roundAgain);
        roundPause = FIRST_PAUSE_MS;
    }

    /** Until it is done: a gap that is not filled now would stay until the next connection. */
    function startRound(): Promise<void> {
        clearTimeout(nextRound);
        nextRound = undefined;
        if (stopped) return Promise.resolve();
        if (round) {
            roundAgain = true;
            return round;
        }
        round = catchUpAll()
            .catch((error: unknown) => {
                onError(error);
                if (stopped) return;
                nextRound = setTimeout(() => void startRound(), roundPause);
                roundPause = Math.min(roundPause * 2, LONGEST_PAUSE_MS);
            })
            .finally(() => {
                round = null;
            });
        return round;
    }

    /**
     * A message that arrives live can have others missing before it: it was not caught up since
     * the last connection, or that failed. The chat as usually opened then ends before it (the gap
     * mark, as after a look-up), and what is missing is asked for. One's own is not held back: it
     * would look as if it was never sent.
     */
    async function takeIn(message: Message) {
        const { channelId } = message;
        const own = (message.sender as { userId?: string } | null)?.userId === userId;
        const behind = !current.has(channelId) && inMainTimeline(message) && !own;
        const cursor = behind ? ((await store.cursor(channelId, "main")) ?? "") : "";
        const marked = behind ? await store.mark(chatMarks.gap(channelId)) : null;
        // An earlier mark that still stands is nearer to what is complete.
        let end = marked !== null && marked >= cursor ? marked : null;
        if (behind && end === null) {
            const [newest] = await store.page(channelId, null, 1);
            end = newest && newest.tsSent > cursor ? newest.tsSent : cursor;
            // Nothing is on the device before it.
            if (!end || message.tsSent <= end) end = null;
            else await store.setMark(chatMarks.gap(channelId), end);
        }
        await store.save(message);
        if (end !== null && message.tsSent > end) void catchUp(channelId);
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

    /** Sends the files of one message. True when all of them are on the server. */
    async function uploadFiles(message: Unsent): Promise<boolean | "later"> {
        for (const file of filesToSend(message)) {
            if (!upload || stopped) return false;
            const result = await upload(file, message.channelId);
            if ("url" in result) {
                await store.fileUploaded(message.correlationId, file.id, result.url);
                continue;
            }
            const { problem } = result;
            // Its message was deleted, or this is a sign-out.
            if (problem === "cancelled") return false;
            if (problem === "offline" || problem === "server") return "later";
            await store.failUnsent(message.correlationId, problem);
            if (result.refusal) onRefused(message, result.refusal);
            return false;
        }
        return true;
    }

    /**
     * One file at a time, so a large one does not hold back the messages of other chats. One that
     * did not get through rests until the next try, and those after it have their turn.
     */
    async function uploadWaiting() {
        let late = false;
        for (;;) {
            uploadAgain = false;
            const next = (await store.unsent()).find(
                (u) => !u.failed && !resting.has(u.correlationId) && filesToSend(u).length
            );
            if (!next || stopped) {
                if (uploadAgain && !stopped) continue;
                break;
            }
            const done = await uploadFiles(next);
            if (done !== true) resting.add(next.correlationId);
            if (done === "later") late = true;
            // The current pass may have gone past its chat already. Also after a refusal: it no
            // longer holds back what was written after it.
            else void (flushing ?? Promise.resolve()).then(flush);
        }
        if (late) uploadLater();
        else if (uploadRetry === undefined) uploadPause = FIRST_PAUSE_MS;
    }

    function uploadLater() {
        if (uploadRetry !== undefined || stopped) return;
        uploadRetry = setTimeout(() => {
            wakeUploads();
            startUploads();
        }, uploadPause);
        uploadPause = Math.min(uploadPause * 2, LONGEST_PAUSE_MS);
    }

    /** Those that rest are tried again with the next pass. */
    function wakeUploads() {
        clearTimeout(uploadRetry);
        uploadRetry = undefined;
        resting.clear();
    }

    function startUploads() {
        uploadAgain = true;
        if (!upload || stopped) return;
        uploading ??= uploadWaiting()
            .catch(onError)
            .finally(() => {
                uploading = null;
            });
    }

    /**
     * Sends what waits, oldest first. Without an answer, or with one about the whole connection,
     * it stops. A message the server failed on, or that was refused by something other than the
     * API, holds back only its own chat, so the order there stays, and is tried again later. One
     * with files that are not on the server yet does too.
     */
    async function sendWaiting() {
        const tried = new Set<string>();
        const held = new Set<string>();
        const waitForFiles = new Set<string>();
        for (;;) {
            const next = (await store.unsent()).find(
                (u) =>
                    !u.failed &&
                    !held.has(u.channelId) &&
                    !waitForFiles.has(u.channelId) &&
                    !tried.has(u.correlationId)
            );
            if (!next) break;
            tried.add(next.correlationId);
            if (filesToSend(next).length) {
                waitForFiles.add(next.channelId);
                startUploads();
                continue;
            }
            const ack = (await send("message.send", {
                correlation_id: next.correlationId,
                channel_id: next.channelId,
                body: withFiles(next.body, next.attachments),
                body_text: next.bodyText,
                ...(next.parentId ? { parent_id: next.parentId } : {}),
                ...(next.parentId && next.alsoInChannel ? { also_in_channel: true } : {}),
                ...(next.draftId ? { metadata: { draftId: next.draftId } } : {}),
            })) as Ack | null;
            if (ack?.ok && isMessage(ack.data)) {
                // For the sender alone: it is not part of the message.
                const { nonMemberMentions, ...message } = ack.data as typeof ack.data & {
                    nonMemberMentions?: unknown;
                };
                await store.confirm(message as typeof ack.data, next.correlationId);
                onOwn(message as typeof ack.data);
                if (nonMemberMentions) onNotNotified(nonMemberMentions);
            } else if (ack && (isFinal(ack) || refusalFrom(ack.refusal))) {
                await store.failUnsent(next.correlationId);
                const refusal = refusalFrom(ack.refusal);
                if (refusal) onRefused(next, refusal);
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

        /** The list of chats changed: what was passed over of a chat that is in it now is fetched. */
        listed() {
            for (const channelId of passed) {
                if (!here(channelId)) continue;
                passed.delete(channelId);
                void catchUp(channelId);
            }
        },

        /** At sign-out: nothing is sent again by itself after this. */
        stop() {
            stopped = true;
            cancelRetry();
            clearTimeout(uploadRetry);
            clearTimeout(nextRound);
        },

        /**
         * Kept on the device first, so it is not lost whatever happens next. `onKept` runs then,
         * before anything is sent.
         */
        async write(
            message: Pick<
                Unsent,
                | "channelId"
                | "body"
                | "bodyText"
                | "parentId"
                | "alsoInChannel"
                | "attachments"
                | "draftId"
            >,
            onKept?: () => Promise<void>
        ) {
            await store.addUnsent({
                ...message,
                correlationId: newId(),
                createdAt: now(),
                failed: false,
            });
            await onKept?.().catch(onError);
            await flush();
        },

        /**
         * One that was written outside of the app's screens, under an id it was maybe sent with
         * already. Taken in once, however often it is handed over.
         */
        async adopt(message: Omit<Unsent, "failed">) {
            const there = await store.unsent();
            if (!there.some((one) => one.correlationId === message.correlationId)) {
                await store.addUnsent({ ...message, failed: false });
            }
        },

        /** The person wants a failed message sent after all. */
        async retry(correlationId: string) {
            await store.retryUnsent(correlationId);
            resting.delete(correlationId);
            await flush();
        },

        /** What waits goes first: a fetched copy does not say which waiting message it was. */
        async onConnected() {
            // What was sent while there was no connection did not arrive.
            current.clear();
            wakeUploads();
            await flush();
            await startRound();
        },

        async onEvent(name: string, payload: unknown) {
            const event = (payload ?? {}) as Record<string, unknown>;
            const channelId = typeof event.channelId === "string" ? event.channelId : null;
            if (name === "message.created" || name === "message.updated") {
                if (!isMessage(event)) return;
                const { correlation_id: correlationId, ...message } = event as typeof event & {
                    correlation_id?: unknown;
                };
                const waited =
                    typeof correlationId === "string" &&
                    (await store.unsent()).some((one) => one.correlationId === correlationId);
                if (!waited && !here(event.channelId)) {
                    passed.add(event.channelId);
                    return;
                }
                if (typeof correlationId === "string") {
                    await store.confirm(message as typeof event, correlationId);
                } else {
                    // One at a time for a chat: the next one's place depends on this one.
                    await arrivals(event.channelId, () => takeIn(message as typeof event));
                }
                // The answer to the send may be lost, and this is all that is heard of it.
                const sender = event.sender as { userId?: string } | null | undefined;
                if (name === "message.created" && sender?.userId === userId) {
                    onOwn(message as typeof event);
                }
                if (passed.delete(event.channelId)) await catchUp(event.channelId);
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
            } else if (name === "reaction.added" || name === "reaction.removed") {
                const change = reactionOf(name, event);
                if (!change || typeof event.messageId !== "string") return;
                // An answer already on its way may not have it and would undo it.
                if (channelId && running.has(channelId)) again.add(channelId);
                await store.react(event.messageId, change);
            } else if (channelId && name === "message.deleted") {
                if (here(channelId)) await catchUp(channelId);
            }
        },
    };
}

export { isFinal };
