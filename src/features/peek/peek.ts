/**
 * What a held row of a list shows without being opened: the messages of a chat or a thread, a
 * task, or a note's name. Looking is not reading: nothing here marks anything.
 */
import type { useRouter } from "expo-router";

import { toRoute } from "@/features/links/to-route";
import type { Target } from "@shared/inbox-row";
import { isNumber } from "@shared/linked";
import type { NoteKind } from "@shared/links";
import type { Message } from "@shared/messages";

export type Peek =
    | { kind: "chat"; id: string; messageId?: string }
    | { kind: "thread"; chatId: string; rootId: string }
    | { kind: "task"; id: string }
    /** A note's text is not on the phone, so the words of the row that points at it go along. */
    | { kind: "note"; id: string; noteKind: NoteKind; words: string[] };

/** What a row of the inbox points at, and where it opens. Null: there is nothing to look into. */
export function peekOf(
    target: Target | null,
    words: string[]
): { peek: Peek; path: string } | null {
    if (!target || "web" in target || "report" in target) return null;
    if ("thread" in target) {
        const { chatId, rootId } = target.thread;
        return {
            peek: { kind: "thread", chatId, rootId },
            path: `/chat/${chatId}/thread/${rootId}`,
        };
    }
    const link = target.app;
    const path = toRoute(link);
    switch (link.screen) {
        case "chat": {
            const { id, threadId, messageId, commentId } = link;
            if (commentId && isNumber(threadId)) {
                return { peek: { kind: "task", id: threadId }, path };
            }
            // A link of the website counts its messages in another way.
            if (threadId && !isNumber(threadId)) {
                return { peek: { kind: "thread", chatId: id, rootId: threadId }, path };
            }
            const at = messageId && !threadId && !isNumber(messageId) ? messageId : undefined;
            return { peek: { kind: "chat", id, messageId: at }, path };
        }
        case "task":
            return { peek: { kind: "task", id: link.id }, path };
        case "note":
            return { peek: { kind: "note", id: link.id, noteKind: link.kind, words }, path };
        default:
            return null;
    }
}

/** A message in its chat or its thread. */
export function messagePeek({ channelId, id, isThreadReply, threadRootId }: Message): Peek {
    return isThreadReply && typeof threadRootId === "string"
        ? { kind: "thread", chatId: channelId, rootId: threadRootId }
        : { kind: "chat", id: channelId, messageId: id };
}

/** The same address, saying which row of the inbox was looked into before it was opened. */
export const peekedPath = (path: string, key: string): string =>
    `${path}${path.includes("?") ? "&" : "?"}peeked=${encodeURIComponent(key)}`;

/**
 * The first of them that was not read, from the read position of the chat. `messages` is newest
 * first. Null when that is not known: then the end of the chat is shown.
 */
export function firstUnread(
    messages: Message[],
    chat: { unreadCount: number; lastReadSeq?: number | null } | null,
    userId: string
): string | null {
    if (!chat?.unreadCount || chat.lastReadSeq === undefined) return null;
    let first: string | null = null;
    for (const message of messages) {
        // Someone who wrote here had read what was before it.
        const mine = (message.sender as { userId?: string } | null)?.userId === userId;
        if (mine || Number(message.seq) <= (chat.lastReadSeq ?? 0)) break;
        first = message.id;
    }
    return first;
}

/** The same as a sheet, for who cannot hold a row, such as with VoiceOver's actions. */
export interface PeekRequest {
    peek: Peek;
    /** Does what a tap on the row does. */
    open: () => void;
}

let request: PeekRequest | null = null;

export function openPeek(router: ReturnType<typeof useRouter>, next: PeekRequest): void {
    request = next;
    router.push("/peek");
}

export const currentPeek = (): PeekRequest | null => request;
