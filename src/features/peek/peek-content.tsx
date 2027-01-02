/**
 * What is looked into, drawn from the device's copy. It never marks anything as read: only the
 * screens of a chat and of the inbox do that.
 */
import { SymbolView } from "expo-symbols";
import { createContext, type ReactNode, use, useEffect, useMemo, useState } from "react";
import { View } from "react-native";

import { MarkedText } from "@/components/marked-text";
import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { ChatSkeleton } from "@/features/chat/chat-skeleton";
import { joins } from "@/features/chat/message-groups";
import { type Me, MessageRow, sentAt } from "@/features/chat/message-row";
import { useRoom, useThread } from "@/features/chat/use-room";
import { useChat } from "@/features/chats/use-chats";
import { EmojiText } from "@/features/emoji/emoji-text";
import { useNotes } from "@/features/notes/use-notes";
import { useFolds } from "@/features/safety/use-folds";
import { useBlockedIds } from "@/features/safety/use-safety";
import { useSessionState } from "@/features/session/session";
import { PriorityBars, priorityName, StatusIcon, statusWord } from "@/features/tasks/status";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { usePage } from "@/features/tasks/use-tasks";
import { chatPicture } from "@/features/pictures/use-picture";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useIconScale, useLargeText } from "@/theme";
import { plainText, readBody } from "@shared/body";
import { bodyMarks } from "@shared/marks";
import { chatName, quieted } from "@shared/chat-row";
import { ChatKind, isUnread } from "@shared/chats";
import { format } from "@shared/format";
import { GENOS, isGenosAuthor } from "@shared/genos-author";
import type { Message } from "@shared/messages";
import { statusName } from "@shared/task-list";

import { firstUnread, type Peek } from "./peek";

/** More than fit, from either end. */
const SHOWN = 15;
const COMMENTS = 3;

/** The sheet it stands in. */
const Sheet = createContext<{
    /** Is told how high the whole of what is looked into is. */
    onHeight?: (height: number) => void;
    /** The sheet is as high as all of it. */
    low?: boolean;
}>({});

export function PeekContent({
    peek,
    onHeight,
    low,
}: {
    peek: Peek;
    onHeight?: (height: number) => void;
    low?: boolean;
}) {
    const sheet = useMemo(() => ({ onHeight, low }), [onHeight, low]);
    return (
        <Sheet value={sheet}>
            <Looked peek={peek} />
        </Sheet>
    );
}

function Looked({ peek }: { peek: Peek }) {
    switch (peek.kind) {
        case "chat":
            return <ChatPeek id={peek.id} messageId={peek.messageId} />;
        case "thread":
            return <ThreadPeek chatId={peek.chatId} rootId={peek.rootId} />;
        case "task":
            return <TaskPeek id={peek.id} />;
        case "note":
            return <NotePeek peek={peek} />;
    }
}

/**
 * What fits stands at the top. Of what is longer, `end` shows the end. `loading` fills the room
 * there is, so it says nothing about the height.
 */
function Frame({
    head,
    end = false,
    loading = false,
    children,
}: {
    head: ReactNode;
    end?: boolean;
    loading?: boolean;
    children: ReactNode;
}) {
    const { onHeight, low } = use(Sheet);
    const large = useLargeText();
    const [top, setTop] = useState(0);
    const [body, setBody] = useState(0);
    useEffect(() => {
        if (top && body) onHeight?.(top + body);
    }, [top, body, onHeight]);
    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            <View
                testID="looked-into-head"
                onLayout={({ nativeEvent }) => setTop(nativeEvent.layout.height)}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.separator,
                }}
            >
                {head}
            </View>
            {loading ? (
                <View style={{ flex: 1, overflow: "hidden" }}>{children}</View>
            ) : (
                <View
                    testID="looked-into-room"
                    // A low sheet has room for all of it, but its view can be told a smaller
                    // height: then the first words stood under the head, above empty room.
                    style={{
                        flex: 1,
                        overflow: low ? "visible" : "hidden",
                        justifyContent: end && !low ? "flex-end" : "flex-start",
                    }}
                >
                    <View style={{ flexShrink: 0, minHeight: "100%" }}>
                        <View
                            testID="looked-into"
                            // At large text the last line met the sheet's round corner.
                            style={large && { paddingBottom: spacing.lg }}
                            onLayout={({ nativeEvent }) => setBody(nativeEvent.layout.height)}
                        >
                            {children}
                        </View>
                    </View>
                </View>
            )}
        </View>
    );
}

function Head({ mark, title, detail }: { mark: ReactNode; title: string; detail?: string }) {
    return (
        <>
            {mark}
            <View style={{ flex: 1 }}>
                <ThemedText variant="headline" numberOfLines={2} accessibilityRole="header">
                    {title}
                </ThemedText>
                {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
            </View>
        </>
    );
}

function Said({ text }: { text: string }) {
    return (
        <ThemedText variant="secondary" style={{ textAlign: "center", padding: spacing.lg }}>
            {text}
        </ThemedText>
    );
}

function useMe(): Me {
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const userId = account?.userId ?? "";
    const name = account?.name ?? "";
    return useMemo(() => ({ userId, name }), [userId, name]);
}

/** Messages, oldest first. */
function Messages({
    messages,
    newFrom,
    thread,
    kind,
}: {
    messages: Message[];
    newFrom: string | null;
    thread?: boolean;
    kind?: number;
}) {
    const times = useTimes();
    const now = useToday();
    const me = useMe();
    const dated = useMemo(
        () =>
            messages.map((message, i) => ({
                message,
                newDay: i === 0 || daysBetween(sentAt(messages[i - 1]!), sentAt(message)) !== 0,
            })),
        [messages]
    );
    const foldOf = useFolds(dated, kind);
    return (
        <View>
            {dated.map(({ message, newDay: startsDay }, index) => {
                const before = dated[index - 1]?.message;
                const at = sentAt(message);
                const isNew = message.id === newFrom;
                return (
                    <View key={message.id}>
                        <MessageRow
                            bare
                            item={message}
                            me={me}
                            times={times}
                            offline={false}
                            isNew={isNew}
                            joined={
                                !startsDay &&
                                !isNew &&
                                // Replies may be left out between the first message and these.
                                !(thread && index === 1) &&
                                // Who wrote it is said again under a message that is folded away.
                                !foldOf(before!.id)?.hidden &&
                                joins(before, message, { me: me.userId, thread, kind })
                            }
                            day={startsDay ? times.day(at, now) : null}
                            fold={foldOf(message.id)}
                        />
                    </View>
                );
            })}
        </View>
    );
}

function ChatPeek({ id, messageId }: { id: string; messageId?: string }) {
    const t = useMessages();
    const me = useMe();
    const blocked = useBlockedIds();
    const kept = useChat(id);
    // As its row in the list: nothing of a blocked person's chat is new.
    const chat = kept && quieted(kept, blocked);
    const { state, broken } = useRoom(id, messageId);
    const { messages, status, target, newFrom } = state;
    const name = chat ? chatName(chat, me.userId, t.chats.row) : t.detail.chat;
    const direct = chat?.kind === ChatKind.direct;

    const unread = newFrom ?? firstUnread(messages, chat, me.userId);
    // The message a row points at, else the first one not read.
    const from = target === "here" ? messageId! : unread;
    const place = from ? messages.findIndex((message) => message.id === from) : -1;
    const shown = useMemo(
        () =>
            (place < 0
                ? messages.slice(0, SHOWN)
                : messages.slice(Math.max(0, place + 1 - SHOWN), place + 1)
            )
                .slice()
                .reverse(),
        [messages, place]
    );
    const failed = broken || status === "failed";
    const said =
        status === "gone"
            ? t.chat.gone.title
            : failed
              ? t.chat.failed.title
              : status === "ready" && target !== "looking"
                ? format(direct ? t.chat.emptyDirect : t.chat.emptyGroup, { name })
                : null;
    return (
        <Frame
            // From the place it starts at, else its end.
            end={place < 0}
            loading={!shown.length && !said}
            head={
                <Head
                    mark={
                        <Avatar
                            name={name}
                            kind={
                                direct
                                    ? "person"
                                    : chat?.kind === ChatKind.project
                                      ? "project"
                                      : "group"
                            }
                            size={32}
                            {...chatPicture(chat)}
                        />
                    }
                    title={name}
                    detail={
                        chat?.unreadCount
                            ? format(t.chats.row.unread, { count: chat.unreadCount })
                            : chat && isUnread(chat)
                              ? t.chats.row.marked
                              : undefined
                    }
                />
            }
        >
            {shown.length ? (
                <Messages messages={shown} newFrom={unread} kind={chat?.kind} />
            ) : said ? (
                <Said text={said} />
            ) : (
                <ChatSkeleton />
            )}
        </Frame>
    );
}

function ThreadPeek({ chatId, rootId }: { chatId: string; rootId: string }) {
    const t = useMessages();
    const me = useMe();
    const chat = useChat(chatId);
    const { state, broken } = useThread(chatId, rootId);
    const { root, replies, status, missing } = state;
    const name = chat ? chatName(chat, me.userId, t.chats.row) : t.detail.chat;
    const shown = useMemo(() => {
        const latest = replies.slice(0, SHOWN).reverse();
        return root ? [root, ...latest] : latest;
    }, [root, replies]);
    const failed = missing || status === "failed" || broken;
    return (
        <Frame
            end
            loading={!shown.length && !failed && status !== "ready"}
            head={
                <Head
                    mark={
                        <SymbolView
                            name="bubble.left.and.bubble.right"
                            tintColor={colors.textSecondary}
                            size={26}
                        />
                    }
                    title={t.chat.thread.title}
                    detail={name}
                />
            }
        >
            {shown.length ? (
                <Messages messages={shown} newFrom={null} thread kind={chat?.kind} />
            ) : failed ? (
                <Said text={t.chat.failed.title} />
            ) : status === "ready" ? null : (
                <ChatSkeleton />
            )}
        </Frame>
    );
}

function TaskPeek({ id }: { id: string }) {
    const blocked = useBlockedIds();
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const scale = useIconScale();
    const page = usePage(`task:${id}`);
    const task = page.value?.task;
    const body = useMemo(
        () => (task ? plainText(readBody(task.body, t.chats.row.refs), t.chats.row.media) : ""),
        [task, t]
    );
    if (!page.value || !task) {
        return (
            <Frame
                loading={page.status === "loading"}
                head={<Head mark={null} title={t.detail.task} />}
            >
                {page.status === "loading" ? (
                    <TaskSkeleton screen />
                ) : (
                    <Said
                        text={page.status === "gone" ? t.tasks.gone.title : t.tasks.failed.title}
                    />
                )}
            </Frame>
        );
    }
    const talk = page.value.comments.slice(-COMMENTS);
    return (
        <Frame
            head={
                <Head
                    mark={<StatusIcon status={task.status} size={24 * scale} />}
                    title={task.title}
                    detail={task.displayId}
                />
            }
        >
            <View style={{ gap: spacing.sm, padding: spacing.md }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
                    <ThemedText variant="secondary">
                        {statusWord(statusName(task, page.value.statuses), t)}
                    </ThemedText>
                    {task.priority ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <PriorityBars priority={task.priority} scale={scale} />
                            <ThemedText variant="secondary">
                                {priorityName(task.priority, t)}
                            </ThemedText>
                        </View>
                    ) : null}
                    {task.assignee ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Avatar
                                name={task.assignee.name}
                                size={22 * scale}
                                userId={task.assignee.userId}
                            />
                            <ThemedText variant="secondary">{task.assignee.name}</ThemedText>
                        </View>
                    ) : null}
                </View>
                {body ? (
                    <MarkedText
                        numberOfLines={8}
                        text={body}
                        marks={bodyMarks(task?.body, t.chats.row.refs)}
                    />
                ) : null}
                {talk.map((comment) => (
                    <View
                        key={comment.id}
                        style={{
                            borderTopWidth: 1,
                            borderTopColor: colors.separator,
                            paddingTop: spacing.sm,
                            gap: 2,
                        }}
                    >
                        <View
                            style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}
                        >
                            <ThemedText
                                variant="footnote"
                                style={{ flexShrink: 1, fontWeight: "600" }}
                            >
                                {[
                                    isGenosAuthor(comment.by.userId) ? GENOS : comment.by.name,
                                    times.short(comment.at, now),
                                ].join(" · ")}
                            </ThemedText>
                            {comment.app ? <ViaAppMark app={comment.app} /> : null}
                        </View>
                        <MarkedText
                            marks={bodyMarks(comment.body, t.chats.row.refs)}
                            variant="secondary"
                            numberOfLines={3}
                            text={
                                blocked.has(comment.by.userId ?? "")
                                    ? format(t.safety.fold.comment, { name: comment.by.name })
                                    : plainText(
                                          readBody(comment.body, t.chats.row.refs),
                                          t.chats.row.media
                                      )
                            }
                        />
                    </View>
                ))}
            </View>
        </Frame>
    );
}

function NotePeek({ peek }: { peek: Extract<Peek, { kind: "note" }> }) {
    const t = useMessages();
    const scale = useIconScale();
    const { page } = useNotes();
    const lists = page.value;
    const note = [...(lists?.notes ?? []), ...(lists?.recent ?? [])].find(
        ({ id, kind }) => id === peek.id && kind === peek.noteKind
    );
    return (
        <Frame
            head={
                <Head
                    mark={
                        <SymbolView
                            name="doc.text"
                            tintColor={colors.textSecondary}
                            size={26 * scale}
                        />
                    }
                    title={note?.title || t.peek.note}
                    detail={note?.place || undefined}
                />
            }
        >
            <View style={{ padding: spacing.md, gap: spacing.sm }}>
                {peek.words.filter(Boolean).map((words, index) => (
                    <EmojiText
                        key={index}
                        variant={index ? "body" : "secondary"}
                        text={index ? words : [{ text: words, plain: true }]}
                    />
                ))}
            </View>
        </Frame>
    );
}
