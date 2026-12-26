/** Takes answers that were typed in a notification, and did not get through, into the open team. */
import { pushReplies } from "@/platform/push-replies";
import { compose } from "@shared/compose";
import type { Unsent } from "@shared/messages";

interface Taker {
    from: Pick<typeof pushReplies, "waiting" | "take" | "send">;
    sync: { adopt(message: Omit<Unsent, "failed">): Promise<void>; flush(): Promise<void> };
    teamId: string;
}

/**
 * Each goes into the queue of the app's own messages, where the person sees it and can change what
 * becomes of it. One of another team has no chat here, so the phone tries that once more itself.
 * The answer: the ids of those the app has now.
 */
export async function takeReplies({ from, sync, teamId }: Taker): Promise<string[]> {
    const took: string[] = [];
    for (const reply of await from.waiting()) {
        if (reply.team && reply.team !== teamId) {
            await from.send(reply.id);
            continue;
        }
        const message = compose(reply.text, [], []);
        if (message) {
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

/**
 * Whether a notification that comes while the app is open says that an answer did not get through,
 * and the app has taken that answer now. Then there is nothing to say.
 */
export async function tookUnsent(notice: string, take: () => Promise<string[]>): Promise<boolean> {
    if (!notice.startsWith(pushReplies.notice(""))) return false;
    const took = await take().catch(() => []);
    return took.some((id) => pushReplies.notice(id) === notice);
}
