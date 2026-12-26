/**
 * Messages of one person in a row are one group: only the first shows who wrote it and when. The
 * rule is the one of the web app (`computeMessageItemMetas`).
 */
import { ChatKind } from "@shared/chats";

import { isUnsent, type Item, sentAt } from "./item";

const WINDOW_MS = 10 * 60 * 1000;

const senderId = (item: Item, me: string) =>
    isUnsent(item) ? me : (item.sender as { userId?: string } | null)?.userId;

/** Who wrote it is always said: an AI app, or a reply that is also shown in the chat. */
function standsAlone(item: Item, thread: boolean): boolean {
    if (isUnsent(item)) return !thread && !!item.parentId;
    const via = (item.metadata as { via?: { kind?: unknown } | null } | null | undefined)?.via;
    const byApp = ["oauth", "api_key", "agent"].includes(via?.kind as string);
    return byApp || (!thread && item.isThreadReply);
}

/** Whether `item` goes on with what `before`, the message right above it, began. */
export function joins(
    before: Item | null | undefined,
    item: Item,
    { me, thread = false, kind }: { me: string; thread?: boolean; kind?: number }
): boolean {
    // What is in the chat of a project are its tasks. A chat that is not in the list may be one.
    if (!before || (!thread && (kind === undefined || kind === ChatKind.project))) return false;
    const sender = senderId(item, me);
    return (
        !!sender &&
        sender === senderId(before, me) &&
        Math.abs(sentAt(item) - sentAt(before)) < WINDOW_MS &&
        !standsAlone(item, thread) &&
        !standsAlone(before, thread)
    );
}
