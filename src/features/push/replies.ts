/** Takes answers that were typed in a notification, and did not get through, into the open team. */
import { pushReplies, type WaitingReply } from "@/platform/push-replies";
import { ApiError } from "@shared/api";
import { compose } from "@shared/compose";
import type { Unsent } from "@shared/messages";

interface Taker {
    from: Pick<typeof pushReplies, "waiting" | "take" | "send">;
    sync: { adopt(message: Omit<Unsent, "failed">): Promise<void>; flush(): Promise<void> };
    comments: {
        /** Writes one on its task under this id, so that it is there once. */
        post(taskId: string, body: unknown[], correlationId: string): Promise<void>;
        /** Genos does not take it: its text goes to the task's field, and the person is told. */
        refused(taskId: string, text: string): Promise<void>;
        /** Those that wait for the next try. */
        waits(replies: WaitingReply[]): void;
    };
    teamId: string;
}

/** Genos itself said no. After anything else the next try may do it. */
const isNo = (error: unknown) =>
    error instanceof ApiError &&
    !error.unsent &&
    (error.kind === "rejected" ||
        (error.fromApi && (error.kind === "forbidden" || error.kind === "not-found")));

/** Written under this id before, and deleted since. */
const wasThere = (error: unknown) => error instanceof ApiError && error.status === 410;

/** One after the other: the same one is not taken twice at once. */
function inTurn() {
    let last: Promise<unknown> = Promise.resolve();
    return <T>(work: () => Promise<T>): Promise<T> => {
        const done = last.catch(() => {}).then(work);
        last = done;
        return done;
    };
}
const messagesInTurn = inTurn();
// Apart from the messages: a comment waits for the server, and they must not wait for it.
const commentsInTurn = inTurn();

let signedOut = 0;
/** What is being taken now belongs to the person who signed out: nothing more is done with it. */
export function forgetReplies(): void {
    signedOut += 1;
}

/**
 * A message goes into the queue of the app's own messages, where the person sees it and can change
 * what becomes of it. A comment is sent from here, and stays on the phone until Genos has answered.
 * One of another team has no chat or task here, so the phone tries that once more itself.
 * The answer: the ids of those the app has now.
 */
export async function takeReplies(taker: Taker): Promise<string[]> {
    const messages = await messagesInTurn(() => takeMessages(taker));
    const comments = await commentsInTurn(() => takeComments(taker));
    return [...messages, ...comments];
}

async function takeMessages({ from, sync, teamId }: Taker): Promise<string[]> {
    const took: string[] = [];
    for (const reply of await from.waiting()) {
        if (reply.team && reply.team !== teamId) {
            await from.send(reply.id);
            continue;
        }
        const message = compose(reply.text, [], []);
        if (message && reply.task) continue;
        if (message && reply.chat) {
            await sync.adopt({
                ...message,
                correlationId: reply.id,
                channelId: reply.chat,
                parentId: reply.thread ?? null,
                createdAt: reply.at,
            });
            took.push(reply.id);
        }
        // Only now: until here it is on the phone in its first place.
        await from.take(reply.id);
    }
    // Nobody waits for the server here.
    if (took.length) void sync.flush();
    return took;
}

async function takeComments({ from, comments, teamId }: Taker): Promise<string[]> {
    const began = signedOut;
    const took: string[] = [];
    const later: WaitingReply[] = [];
    for (const reply of await from.waiting()) {
        if (!reply.task || (reply.team && reply.team !== teamId)) continue;
        const message = compose(reply.text, [], []);
        if (!message) continue;
        // One after one that waits would stand before it on the task.
        if (later.some(({ task }) => task === reply.task)) {
            later.push(reply);
            continue;
        }
        try {
            await comments.post(reply.task, message.body, reply.id);
        } catch (error) {
            if (began !== signedOut) return took;
            if (!wasThere(error)) {
                if (!isNo(error)) {
                    later.push(reply);
                    continue;
                }
                await comments.refused(reply.task, reply.text);
            }
        }
        if (began !== signedOut) return took;
        took.push(reply.id);
        await from.take(reply.id);
    }
    comments.waits(later);
    return took;
}

/** iOS shows nothing of a notification whose handler takes three seconds. */
const NOTICE_WAITS_MS = 1500;

/**
 * Whether a notification that comes while the app is open says that an answer did not get through,
 * and the app has taken that answer now. Then there is nothing to say.
 */
export async function tookUnsent(notice: string, take: () => Promise<string[]>): Promise<boolean> {
    if (!notice.startsWith(pushReplies.notice(""))) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<string[]>((done) => {
        timer = setTimeout(() => done([]), NOTICE_WAITS_MS);
    });
    const took = await Promise.race([take().catch((): string[] => []), tooLong]);
    clearTimeout(timer);
    return took.some((id) => pushReplies.notice(id) === notice);
}
