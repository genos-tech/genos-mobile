/** What one row of the chat list says. */
import { type AppDraft, draftLines } from "./app-drafts";
import { bodyOf, type MediaKind, previewOf, type RefWords } from "./body";
import { type Chat, ChatKind, isUnread } from "./chats";
import { format } from "./format";
import { bodyMarks, draftMarks } from "./marks";
import type { Message } from "./messages";
import { noticeOf, type NoticeWords } from "./notice";
import { draftPlain } from "./rich";
import { type ViaApp, writtenBy } from "./via-app";

export type ChatFilter = "all" | "unread" | "direct" | "groups" | "projects";

export const FILTERS: Record<ChatFilter, (chat: Chat) => boolean> = {
    all: () => true,
    unread: isUnread,
    direct: (chat) => chat.kind === ChatKind.direct,
    groups: (chat) => chat.kind === ChatKind.group || chat.kind === ChatKind.people,
    projects: (chat) => chat.kind === ChatKind.project,
};

/**
 * A direct chat with somebody this person blocked: nothing in it asks for them. Its row says so
 * instead of its last words (`chats/chat-row.tsx`), and it counts nowhere as unread.
 */
export function quieted(chat: Chat, blocked: ReadonlySet<string>): Chat {
    const partner = partnerId(chat);
    return partner && blocked.has(partner)
        ? { ...chat, unreadCount: 0, markedUnread: undefined, mentionedAt: null }
        : chat;
}

export interface RowWords {
    you: string;
    /** "{name} (you)": the chat with oneself. */
    self: string;
    unnamed: string;
    refs: RefWords;
    media: Record<MediaKind, string>;
    /** "{count, plural, ...}" */
    images: string;
    /** Text typed here and not sent. */
    draft: string;
    notices: NoticeWords;
}

export interface ChatRow {
    name: string;
    /** What stands in for a picture: the first letter of a person, or a sign for a group. */
    kind: "person" | "group" | "project";
    /** Who wrote the last message, where that is not clear from the chat itself. */
    from: string | null;
    text: string;
    /** The real mentions and links in `text` (`marks.ts`). */
    marks?: string[];
    media: MediaKind | null;
    /** When the last message was sent; null for a chat with none. */
    at: number | null;
    unread: string | null;
    /** Unread by the person's own mark only: there is no number to show. */
    marked: boolean;
    mentioned: boolean;
    /** The line is what the person typed and has not sent, or what an AI app wrote for them. */
    draft: boolean;
    /** A draft waits, but the line shows what has not been read yet. */
    draftWaiting?: boolean;
    /** The AI app the message, or that draft, was written through. */
    viaApp?: ViaApp;
}

/** The server counts to 100 and no further. */
const MOST_UNREAD = 99;

type Person = { userId?: string; userName?: string } | null | undefined;

/** What kind of chat it is, by name. */
export function kindName(kind: number): "direct" | "group" | "project" | "people" {
    if (kind === ChatKind.direct) return "direct";
    if (kind === ChatKind.project) return "project";
    return kind === ChatKind.people ? "people" : "group";
}

/** Who a direct chat is with, or null for any other chat. */
export function partnerId(chat: Chat): string | null {
    if (chat.kind !== ChatKind.direct) return null;
    const id = (chat.dmPartner as { userId?: unknown } | null | undefined)?.userId;
    return typeof id === "string" ? id : null;
}

export function chatName(
    chat: Chat,
    userId: string,
    words: Pick<RowWords, "self" | "unnamed">
): string {
    const title = typeof chat.title === "string" ? chat.title : "";
    if (chat.kind === ChatKind.direct) {
        const partner = chat.dmPartner as Person;
        const name = partner?.userName || title || words.unnamed;
        return partner?.userId === userId ? format(words.self, { name }) : name;
    }
    if (chat.kind === ChatKind.people && Array.isArray(chat.members)) {
        const names = (chat.members as { userId?: string; user?: Person }[])
            .filter((member) => member?.userId !== userId)
            .map((member) => member?.user?.userName)
            .filter(Boolean);
        if (names.length) return names.join(", ");
    }
    return title || words.unnamed;
}

/** `appDraft` is what an AI app wrote for the person to send. Their own words come first. */
export function chatRow(
    chat: Chat,
    userId: string,
    words: RowWords,
    draft = "",
    appDraft?: Pick<AppDraft, "body" | "app">
): ChatRow {
    const last = chat.latestMessage;
    const written = draft
        ? draftPlain(draft)
        : appDraft && draftLines(appDraft.body, words.refs).replace(/\s*\n\s*/g, " ");
    // What is not read yet stays in the row, and the draft only says that it is there.
    const draftWaiting = !!written && !!last && isUnread(chat);
    const typed = draftWaiting ? "" : written;
    // Of what the line shows: nothing is kept of a deleted message.
    const app =
        draft && !draftWaiting
            ? undefined
            : typed
              ? appDraft?.app
              : last?.deletedAt
                ? undefined
                : writtenBy(last?.metadata);
    const sender = last?.sender as (Person & { isSystemUser?: boolean }) | undefined;
    const direct = chat.kind === ChatKind.direct;
    const fromMe = sender?.userId === userId;
    const known = sender?.userName && !sender.isSystemUser;
    return {
        ...(app && { viaApp: app }),
        name: chatName(chat, userId, words),
        kind: direct ? "person" : chat.kind === ChatKind.project ? "project" : "group",
        // The first word is enough here, in either order of names.
        from: typed
            ? words.draft
            : !known
              ? null
              : fromMe
                ? words.you
                : direct
                  ? null
                  : (sender.userName?.split(/\s/)[0] ?? null),
        ...(typed
            ? {
                  text: typed,
                  media: null,
                  ...marksOf(draft ? draftMarks(draft) : bodyMarks(appDraft?.body, words.refs)),
              }
            : messageLine(last, words)),
        draft: !!typed,
        ...(draftWaiting && { draftWaiting }),
        at: last ? Date.parse(last.tsSent) || null : null,
        unread: !chat.unreadCount
            ? null
            : chat.unreadCount > MOST_UNREAD
              ? `${MOST_UNREAD}+`
              : String(chat.unreadCount),
        marked: !chat.unreadCount && isUnread(chat),
        mentioned: chat.unreadCount > 0 && chat.mentionedAt != null,
    };
}

/** What a message says in a list, with a sign for what is not text. */
export function messageLine(
    last: Message | null,
    words: RowWords,
    /** For a place that shows all lines: list rows keep a mark, and "…" says there is more. */
    { whole = false } = {}
): Pick<ChatRow, "text" | "media" | "marks"> {
    if (!last || last.deletedAt) return { text: "", media: null };
    const notice = noticeOf(last, words.notices);
    if (notice) return { text: notice.text, media: null };
    const stored = typeof last.bodyText === "string" ? last.bodyText : "";
    const { systemNotice } = (last.metadata ?? {}) as { systemNotice?: unknown };
    // A task card or a line written by Genos has its words in the stored text only.
    if ((last.taskId != null && !last.isThreadReply) || systemNotice != null) {
        return { text: stored, media: null };
    }
    const body = bodyOf(last);
    const { media, images, lines, more } = previewOf(body, words.refs, 2, { listed: whole });
    if (whole && more && lines.length) lines[lines.length - 1] += "…";
    const marks = marksOf(bodyMarks(body, words.refs));
    if (!media) return { text: lines.join("\n") || stored, media: null, ...marks };
    const label = media === "image" ? format(words.images, { count: images }) : words.media[media];
    return { text: [label, lines[0]].filter(Boolean).join("\n"), media, ...marks };
}

/** Nothing is added to a line that names nothing. */
const marksOf = (marks: string[]) => (marks.length ? { marks } : undefined);
