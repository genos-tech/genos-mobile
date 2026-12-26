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

let last: Promise<unknown> = Promise.resolve();

/**
 * A message goes into the queue of the app's own messages, where the person sees it and can change
 * what becomes of it. A comment is sent from here, and stays on the phone until Genos has answered.
 * One of another team has no chat or task here, so the phone tries that once more itself.
 * The answer: the ids of those the app has now.
 */
export function takeReplies(taker: Taker): Promise<string[]> {
    // One after the other: the same one is not taken twice at once.
    const taken = last.catch(() => {}).then(() => takeWaiting(taker));
    last = taken;
    return taken;
}

async function takeWaiting({ from, sync, comments, teamId }: Taker): Promise<string[]> {
    const took: string[] = [];
    const later: WaitingReply[] = [];
    for (const reply of await from.waiting()) {
        if (reply.team && reply.team !== teamId) {
            await from.send(reply.id);
            continue;
        }
        const message = compose(reply.text, [], []);
        if (message && reply.task) {
            try {
                await comments.post(reply.task, message.body, reply.id);
            } catch (error) {
                if (!wasThere(error)) {
                    if (!isNo(error)) {
                        later.push(reply);
                        continue;
                    }
                    await comments.refused(reply.task, reply.text);
                }
            }
            took.push(reply.id);
        } else if (message && reply.chat) {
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
    comments.waits(later);
    // Nobody waits for the server here.
    if (took.length) void sync.flush();
    return took;
}

/**
 * Whether a notification that comes while the app is open says that an answer did not get through,
 * and the app has taken that answer now. Then there is nothing to say.
 */
export async function tookUnsent(notice: string, take: () => Promise<string[]>): Promise<boolean> {
    if (!notice.startsWith(pushReplies.notice(""))) return false;
    const took = await take().catch(() => []);
    return took.some((id) => pushReplies.notice(id) === notice);
}
