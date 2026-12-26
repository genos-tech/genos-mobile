/** What a block folds away, and how the folded messages are grouped. The rules of the web app. */
import { ChatKind } from "./chats";
import type { Message } from "./messages";
import type { SafetyState } from "./safety";

const senderOf = (message: Message) =>
    (message.sender ?? {}) as { userId?: string; userName?: string };

/** Who sent this, when this person blocked them; null otherwise. */
export function blockedSender(
    message: Message,
    safety: Pick<SafetyState, "on" | "ids" | "list">
): { id: string; name: string } | null {
    if (!safety.on) return null;
    const { userId, userName } = senderOf(message);
    if (!userId) return null;
    // Until the list is known, the server's own mark says it.
    const blocked =
        safety.ids.has(userId) || (safety.list !== "ready" && message.fromBlocked === true);
    return blocked ? { id: userId, name: userName ?? "" } : null;
}

/**
 * Who sent this, when the message is folded in a chat or a thread. A direct chat folds nothing: it
 * holds only what was there before the block. Nor does a project's task card, which is the
 * project's work rather than a message.
 */
export function foldedSender(
    message: Message,
    safety: Pick<SafetyState, "on" | "ids" | "list">,
    chatKind: number | undefined = message.channelKind as number | undefined
): { id: string; name: string } | null {
    if (chatKind === ChatKind.direct) return null;
    const card = chatKind === ChatKind.project && !message.isThreadReply && message.taskId != null;
    return card ? null : blockedSender(message, safety);
}

/**
 * Who sent the last message of a chat, when the list names them instead of showing its words. Not
 * in a direct chat, and not for a task's card.
 */
export function blockedPreview(
    latest: Message | null,
    safety: Pick<SafetyState, "on" | "ids" | "list">,
    chatKind: number
): { id: string; name: string } | null {
    if (!latest || latest.taskId != null || chatKind === ChatKind.direct) return null;
    return blockedSender(latest, safety);
}

/** The folded messages of one person that follow each other, as one line stands for them. */
export interface Run {
    /** The line is drawn above this message, the oldest of the run. */
    first: boolean;
    /** Every message of the run. */
    ids: string[];
    name: string;
}

/**
 * The runs of folded messages, by message id. A run ends with another sender, with a message that
 * is not folded, and where a new day begins.
 */
export function foldRuns(
    oldestFirst: readonly {
        id: string;
        /** Null when the message is not folded. */
        from: { id: string; name: string } | null;
        newDay: boolean;
    }[]
): Map<string, Run> {
    const runs = new Map<string, Run>();
    let open: { from: string; ids: string[]; name: string } | null = null;
    for (const { id, from, newDay } of oldestFirst) {
        if (!from) {
            open = null;
            continue;
        }
        const first = !open || newDay || open.from !== from.id;
        if (first) open = { from: from.id, ids: [], name: from.name };
        open!.ids.push(id);
        runs.set(id, { first, ids: open!.ids, name: open!.name });
    }
    return runs;
}

/** A run is open when "Show" opened any of it: a message that joins it later is shown too. */
export const isOpened = (run: Run, opened: ReadonlySet<string>): boolean =>
    run.ids.some((id) => opened.has(id));
