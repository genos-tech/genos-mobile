import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode, type RefObject, useMemo, useRef } from "react";
import {
    type AccessibilityActionEvent,
    type HostInstance,
    Keyboard,
    type LayoutChangeEvent,
    Pressable,
    useWindowDimensions,
    View,
    type ViewProps,
    type ViewStyle,
} from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { Menu, type MenuHandle, type MenuItem } from "@/components/menu";
import { GenosMark } from "@/components/genos-mark";
import { Comes } from "@/components/moves";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import {
    canOpen,
    useFiles,
    useOpenFile,
    useOutgoing,
    useSending,
} from "@/features/files/use-files";
import { useIsPinned } from "@/features/chat-page/use-pins";
import { useFlagMark } from "@/features/flags/use-flags";
import { openScreen } from "@/features/links/open-address";
import { FoldLine } from "@/features/safety/fold-line";
import type { Fold } from "@/features/safety/use-folds";
import { useBlockedIds } from "@/features/safety/use-safety";
import { Face } from "@/features/people/face";
import { openPerson } from "@/features/people/open-person";
import { type Messages, useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
import { bodyOf, plainText, readBody } from "@shared/body";
import { shownName } from "@shared/file-kind";
import { format } from "@shared/format";
import { GENOS, isGenosAuthor } from "@shared/genos-author";
import type { Attachment, Message, ThreadSummary, Unsent } from "@shared/messages";
import { noticeOf } from "@shared/notice";
import { withFilesHere } from "@shared/outgoing";
import { localAiName } from "@shared/ai-asks";
import { groupReactions } from "@shared/reactions";
import { VIA_APP_NAMES, writtenBy } from "@shared/via-app";

import { useIsHeld, useRow } from "./held";
import { isUnsent, type Item, sentAt } from "./item";
import { ChatAskLine } from "./chat-ask-line";
import { MessageBody, targetOf } from "./message-body";
import { Reactions, Replies } from "./reactions";

export const AVATAR = 36;
const MARK = 13;
/** So much of a message says which one it is. */
const clipped = (words: string) =>
    words.length > 120 ? `${[...words].slice(0, 120).join("")}…` : words || undefined;

/** Above and below a message, so twice that between those of one group. */
const PAD = 4;
/** What else is above the first message of a group. */
export const GROUP_GAP = 6;
/** From the top of a row with large text to who wrote it. */
export const ABOVE_NAME = AVATAR + spacing.xs;

export { isUnsent, type Item, sentAt };

/** The person signed in, as the sender of what is still on its way. */
export interface Me {
    userId: string;
    name: string;
}

/** What the rows of a screen call. The same object for as long as the screen is open. */
export interface RowActions {
    menu: (message: Message) => void;
    /** Opens the thread. Left out inside of one. */
    reply?: (message: Message) => void;
    react: (message: Message, emoji: string) => void;
    /** Shows who reacted, starting with one emoji. */
    who: (message: Message, emoji?: string) => void;
    /** Left out where nothing can be changed. */
    reactMore?: (message: Message) => void;
    /** What can be done with one that was not sent, or not yet. */
    notSent: (item: Unsent, text: string) => MenuItem[];
}

interface RowProps {
    item: Item;
    me: Me;
    times: Times;
    /** The heading of a new day above it. */
    day: string | null;
    /** The unread messages start here. */
    isNew: boolean;
    offline: boolean;
    on?: RowActions;
    /** Who answered it. */
    thread?: ThreadSummary;
    /** When it was answered last. */
    lastReply?: string | null;
    /** A reply to it from here could not be sent. */
    failedReply?: boolean;
    /** It goes on with the message above it, which says who wrote it and when. */
    joined?: boolean;
    /** The one the screen was opened at. It stays marked. */
    found?: boolean;
    /** Tells the height of that one. */
    onFound?: (event: LayoutChangeEvent) => void;
    /** Is given the row when it is the found one. */
    mark?: RefObject<HostInstance | null>;
    /** Only who wrote what: no reactions, no replies and nothing to open. */
    bare?: boolean;
    /** Written by a person this person blocked: the line that stands for it. */
    fold?: Fold | null;
    /** For the line that says who wrote it. */
    headSize?: ViewProps;
}

/** Later it was not sent from this screen just now, but read from the device. */
const JUST_SENT_MS = 1000;
const isJustSent = (item: Item) => isUnsent(item) && Date.now() - item.createdAt < JUST_SENT_MS;

/** Drawn again only when its own message changes, or the day, the language or the connection. */
export const MessageRow = memo(function MessageRow(props: RowProps) {
    const { item, day, isNew, fold, joined } = props;
    const t = useMessages();
    const notice = isUnsent(item) ? null : noticeOf(item, t.chats.row.notices);
    return (
        // One view: the list is upside down and would reverse the order of loose parts.
        <View>
            <RowHeads day={day} isNew={isNew} />
            {fold?.line ? (
                <FoldLine
                    text={fold.line.text}
                    open={fold.line.open}
                    onToggle={fold.line.toggle}
                />
            ) : null}
            {fold?.hidden ? null : notice ? (
                <Notice {...notice} />
            ) : (
                <Comes how="settle" on={isJustSent(item)}>
                    <View style={{ paddingTop: joined && !fold?.line ? 0 : GROUP_GAP }}>
                        <Content {...props} />
                    </View>
                </Comes>
            )}
        </View>
    );
});

/** What stands above a row: its day, and where the unread messages start. */
export function RowHeads({ day, isNew }: { day: string | null; isNew: boolean }) {
    const t = useMessages();
    return (
        <>
            {day ? (
                <ThemedText
                    variant="footnote"
                    accessibilityRole="header"
                    style={{ paddingVertical: spacing.sm, textAlign: "center", fontWeight: "500" }}
                >
                    {day}
                </ThemedText>
            ) : null}
            {isNew ? <NewLine label={t.chat.new} /> : null}
        </>
    );
}

function NewLine({ label }: { label: string }) {
    const line = (
        <View style={{ flex: 1, height: 1, backgroundColor: colors.accentText, opacity: 0.35 }} />
    );
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={label}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
            }}
        >
            {line}
            <ThemedText variant="footnote" style={{ fontWeight: "600", color: colors.accentText }}>
                {label}
            </ThemedText>
            {line}
        </View>
    );
}

/** A line Genos wrote. */
function Notice({ text, taskId }: { text: string; taskId: string | null }) {
    return (
        <ThemedText
            variant="footnote"
            accessibilityRole={taskId ? "button" : "text"}
            onPress={taskId ? () => openScreen({ screen: "task", id: taskId }) : undefined}
            style={{
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.lg,
                textAlign: "center",
            }}
        >
            {text}
        </ThemedText>
    );
}

export const senderOf = (item: Item, me: Me) => {
    const sender = isUnsent(item)
        ? { userId: me.userId, userName: me.name }
        : (item.sender as {
              userId?: string;
              userName?: string;
              avatarImgPath?: string;
              isSystemUser?: boolean;
          } | null);
    const genos = !isUnsent(item) && isGenosAuthor(sender?.userId);
    return {
        genos,
        name: genos ? GENOS : (sender?.userName ?? ""),
        mine: sender?.userId === me.userId,
        userId: sender?.userId,
        /** Whose page there is. A project writes some lines itself, and is nobody. */
        personId:
            sender && "isSystemUser" in sender && sender.isSystemUser ? null : sender?.userId,
        picture: sender && "avatarImgPath" in sender ? sender.avatarImgPath : undefined,
    };
};

function Content(props: RowProps) {
    const { item, me, times, offline, on, thread, lastReply, failedReply, found, bare } = props;
    // Under the line of a folded run it says who wrote it, whatever stands above.
    const joined = !!props.joined && !props.fold?.line;
    const t = useMessages();
    const large = useLargeText();
    const unsent = isUnsent(item) ? item : null;
    const failed = unsent?.failed === true;
    const { genos, name, mine, userId, personId, picture } = senderOf(item, me);
    const sender = name || t.chat.someone;
    const task = taskOf(item);

    const files = useFiles();
    const outgoing = useOutgoing();
    const openFile = useOpenFile();
    const { blocks, text, opens } = useMemo(() => {
        const read = task
            ? []
            : readBody(
                  localAiName(
                      isUnsent(item) ? withFilesHere(item.body, item.attachments) : bodyOf(item),
                      t.tasks.aiAsk.name
                  ),
                  t.chats.row.refs
              );
        const runs = read.flatMap((block) =>
            block.kind === "text"
                ? block.content
                : block.kind === "table"
                  ? block.rows.flat(2)
                  : []
        );
        return {
            blocks: read,
            text: plainText(read, t.chats.row.media),
            opens: [
                ...runs.flatMap((run) => {
                    const open = targetOf(run);
                    return open ? [{ name: run.text, open }] : [];
                }),
                ...read.flatMap((block) => {
                    if (block.kind !== "media" || !canOpen(block.url, files, outgoing)) return [];
                    const label = shownName(block.name) || t.chats.row.media[block.media];
                    return [{ name: label, open: () => void openFile(block.url, block.name) }];
                }),
            ],
        };
    }, [item, task, t, files, outgoing, openFile]);

    const message = unsent ? null : (item as Message);
    const blocked = useBlockedIds();
    const groups = message && !bare ? groupReactions(message, me.userId, blocked) : [];
    // The answers to a task are its comments, which belong to the task.
    const reply = message && !task ? on?.reply : undefined;
    const replies = reply && !bare ? Number(message?.replyCount ?? 0) || 0 : 0;
    const unsentMenu = useRef<MenuHandle>(null);
    const openMenu = message && on ? () => on.menu(message) : undefined;
    const id = bare ? null : (message?.id ?? null);
    const own = useRef<HostInstance>(null);
    const row = (found && props.mark) || own;
    useRow(id, row, !!joined);
    const held = useIsHeld(id);
    const press = () => {
        if (bare) return;
        // The first tap beside the field only puts the keyboard away.
        if (Keyboard.isVisible()) return Keyboard.dismiss();
        if (task) return task.open();
        if (message) return reply ? reply(message) : openMenu?.();
        unsentMenu.current?.open();
    };

    const flag = useFlagMark(id, times);
    const pinned = useIsPinned(bare ? null : message);

    const time = times.clock(sentAt(item));
    const edited = !unsent && !!(item as Message).editedAt;
    const app = writtenBy(message?.metadata);
    /** Files that are not on the server yet: until then it can be taken back. */
    const sending = !!unsent && !failed && !!unsent.attachments?.some((file) => !file.url);
    const waiting = unsent && !failed && offline ? t.chat.waiting : null;
    const notSent = unsent && failed ? problemOf(unsent, t) : null;
    const spoken = [
        found ? t.chat.target.found : null,
        [
            sender,
            time,
            edited && t.chat.edited,
            app && format(t.inbox.words.said.via, { app: VIA_APP_NAMES[app] }),
        ]
            .filter(Boolean)
            .join(", "),
        task ? [task.title, task.detail].join(", ") : text,
        notSent ?? waiting ?? (sending ? t.file.waiting : null),
        groups
            .map(({ emoji, count, names }) => [emoji, names.join(", ") || count].join(" "))
            .join(", "),
        replies ? format(t.chat.thread.replies, { count: replies }) : null,
        failedReply ? t.chat.thread.notSent : null,
        pinned ? t.pinned.mark : null,
        flag ? t.chat.flagged : null,
        flag?.remind ? format(t.chat.reminderSet, { time: flag.remind }) : null,
    ];
    // The whole message is one stop for VoiceOver; what can be opened in it is an action.
    const actions = [
        ...(task ? [{ name: format(t.chat.openTask, { id: task.label }), open: task.open }] : []),
        ...opens.map(({ name: label, open }) => ({
            name: format(t.chat.openLink, { name: label }),
            open,
        })),
        ...(personId ? [{ name: t.person.title, open: () => openPerson(personId, sender) }] : []),
        ...(message && reply ? [{ name: t.chat.thread.reply, open: () => reply(message) }] : []),
        ...(message && on && groups.length
            ? [{ name: t.reactions.who, open: () => on.who(message) }]
            : []),
        ...(message && on?.reactMore && groups.length
            ? [{ name: t.reactions.add, open: () => on.reactMore?.(message) }]
            : []),
        ...(openMenu ? [{ name: t.chat.menu, open: openMenu }] : []),
        // Two links can have the same words.
    ].map((one, index) => ({ label: one.name, open: one.open, name: `open-${index}` }));
    const act = ({ nativeEvent }: AccessibilityActionEvent) => {
        if (nativeEvent.actionName !== "activate") {
            return actions.find((one) => one.name === nativeEvent.actionName)?.open();
        }
        press();
    };

    const line: ViewStyle = {
        flexDirection: "row",
        // A reminder, or the AI app, goes to a line of its own before it cuts the name.
        flexWrap: large || flag?.remind || app ? "wrap" : "nowrap",
        alignItems: "baseline",
        columnGap: spacing.sm,
    };
    const marks = (
        <>
            <ThemedText
                variant="footnote"
                style={{
                    flexShrink: 0,
                    color: colors.textTertiary,
                    fontVariant: ["tabular-nums"],
                }}
            >
                {edited ? `${time}, ${t.chat.edited}` : time}
            </ThemedText>
            {app ? (
                // In words too: the mark alone does not say that an AI app wrote it.
                <View
                    style={{
                        flexDirection: "row",
                        alignItems: "center",
                        alignSelf: "center",
                        gap: spacing.xs,
                    }}
                >
                    <ViaAppMark app={app} spoken />
                    <ThemedText variant="footnote" style={{ color: colors.textTertiary }}>
                        {format(t.inbox.words.said.via, { app: VIA_APP_NAMES[app] })}
                    </ThemedText>
                </View>
            ) : null}
            {pinned ? <PinMark /> : null}
            {flag ? <FlagMark remind={flag.remind} large={large} /> : null}
        </>
    );
    return (
        <Pressable
            ref={row}
            accessible
            onPress={press}
            onLongPress={openMenu}
            accessibilityLabel={spoken.filter(Boolean).join(". ")}
            accessibilityActions={
                bare
                    ? undefined
                    : [
                          ...(message || failed || sending ? [{ name: "activate" }] : []),
                          ...actions.map((one) => ({ name: one.name, label: one.label })),
                      ]
            }
            onAccessibilityAction={bare ? undefined : act}
            style={({ pressed }) => ({
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : 10,
                paddingVertical: PAD,
                paddingHorizontal: spacing.md,
                opacity: held ? 0 : 1,
                backgroundColor:
                    pressed && message ? colors.fill : found ? colors.accentSubtle : undefined,
            })}
        >
            {found ? (
                <View
                    testID="found"
                    onLayout={props.onFound}
                    style={{
                        position: "absolute",
                        start: 0,
                        top: 0,
                        bottom: 0,
                        width: 3,
                        backgroundColor: colors.accentText,
                    }}
                />
            ) : null}
            {joined ? (
                large ? null : (
                    <View style={{ width: AVATAR }} />
                )
            ) : genos ? (
                <GenosMark size={AVATAR} />
            ) : bare || !personId ? (
                <Avatar name={sender} size={AVATAR} userId={userId} path={picture} />
            ) : (
                <Face
                    name={sender}
                    size={AVATAR}
                    userId={personId}
                    path={picture}
                    onLongPress={openMenu}
                />
            )}
            <View style={{ flex: large ? undefined : 1 }}>
                {joined ? null : (
                    <View {...props.headSize} style={line}>
                        <ThemedText
                            variant="secondary"
                            numberOfLines={large ? undefined : 1}
                            style={{
                                flexShrink: 1,
                                fontWeight: "600",
                                color: mine ? colors.accentText : colors.text,
                            }}
                        >
                            {sender}
                        </ThemedText>
                        {marks}
                    </View>
                )}
                {task ? (
                    <TaskCard {...task} onLongPress={openMenu} />
                ) : (
                    <View style={{ opacity: unsent && !failed ? 0.62 : 1 }}>
                        <MessageBody blocks={blocks} onLongPress={openMenu} />
                    </View>
                )}
                {message && mine && !bare && !task ? (
                    <ChatAskLine
                        channelId={message.channelId}
                        messageId={message.id}
                        version={String(message.tsUpdated)}
                        body={message.body}
                    />
                ) : null}
                {joined && (edited || pinned || flag) ? <View style={line}>{marks}</View> : null}
                {waiting && !sending ? (
                    <State icon="clock" color={colors.textSecondary} text={waiting} />
                ) : null}
                {unsent && on && (sending || notSent) ? (
                    <Menu
                        ref={unsentMenu}
                        label={notSent ?? waiting ?? t.file.waiting}
                        // The words that "Delete" takes, in sight while it is chosen.
                        title={clipped(text)}
                        items={on.notSent(unsent, text)}
                        testPress={notSent ? "unsent-menu" : undefined}
                        // At a large text size as wide as the message: with a width of its own
                        // it was measured as one line, and the end of its words was cut off.
                        style={{ alignSelf: large ? "stretch" : "flex-start", maxWidth: "100%" }}
                    >
                        {(pressed) => (
                            <View style={{ opacity: pressed ? 0.6 : 1 }}>
                                {notSent ? (
                                    <State
                                        icon="exclamationmark.circle.fill"
                                        color={colors.danger}
                                        text={notSent}
                                        strong
                                    />
                                ) : waiting ? (
                                    <State
                                        icon="clock"
                                        color={colors.textSecondary}
                                        text={waiting}
                                    />
                                ) : (
                                    <Sending files={unsent.attachments!} />
                                )}
                            </View>
                        )}
                    </Menu>
                ) : null}
                {message && !bare ? (
                    <Reactions
                        groups={groups}
                        onPress={(emoji) => on?.react(message, emoji)}
                        onLongPress={(emoji) => on?.who(message, emoji)}
                        onAdd={on?.reactMore && (() => on.reactMore?.(message))}
                    />
                ) : null}
                {message && replies ? (
                    <Replies
                        count={replies}
                        thread={thread}
                        last={lastReply ?? null}
                        onPress={() => reply?.(message)}
                        onLongPress={() => openMenu?.()}
                    />
                ) : null}
                {failedReply ? (
                    <State
                        icon="exclamationmark.circle.fill"
                        color={colors.danger}
                        text={t.chat.thread.notSent}
                        strong
                    />
                ) : null}
            </View>
        </Pressable>
    );
}

/** Why a message was not sent. Only what the person can do something about is told apart. */
function problemOf({ problem }: Unsent, t: Messages): string {
    const words = t.file.problem;
    if (problem?.kind === "missing") return words.missing;
    if (problem?.kind === "cropped") return words.cropped;
    if (problem?.kind === "no-room") return words.noRoom[problem.why];
    if (problem?.kind !== "too-large") return t.chat.notSent;
    return problem.limitMb === null
        ? words.tooLargePlain
        : format(words.tooLarge, { limit: problem.limitMb });
}

function Sending({ files }: { files: Attachment[] }) {
    const t = useMessages();
    const percent = useSending(files);
    return (
        <State
            icon={percent === null ? "clock" : "arrow.up.circle"}
            color={colors.textSecondary}
            text={percent === null ? t.file.waiting : format(t.file.sending, { percent })}
        />
    );
}

/** Beside the name: the person flagged this message, and when they are reminded of it. */
/** As beside a pinned chat in the list. */
function PinMark() {
    const size = MARK * Math.max(1, useWindowDimensions().fontScale);
    return (
        <SymbolView
            testID="mark-pinned"
            name="pin.fill"
            tintColor={colors.textTertiary}
            size={size}
            style={{ alignSelf: "center" }}
        />
    );
}

function FlagMark({ remind, large }: { remind: string | null; large: boolean }) {
    const size = MARK * Math.max(1, useWindowDimensions().fontScale);
    return (
        <View
            style={{
                // With large text it is wider than the screen: its words go on in a second line.
                flexShrink: large ? 1 : 0,
                maxWidth: "100%",
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "center",
                gap: spacing.xs,
            }}
        >
            <SymbolView
                testID="mark-flagged"
                name="flag.fill"
                tintColor={colors.flag}
                size={size}
            />
            {remind ? (
                <>
                    <SymbolView name="bell.fill" tintColor={colors.warn} size={size} />
                    <ThemedText
                        variant="footnote"
                        style={{
                            flexShrink: 1,
                            color: colors.warn,
                            fontVariant: ["tabular-nums"],
                        }}
                    >
                        {remind}
                    </ThemedText>
                </>
            ) : null}
        </View>
    );
}

function State({
    icon,
    color,
    text,
    strong,
}: {
    icon: SymbolViewProps["name"];
    color: (typeof colors)[keyof typeof colors];
    text: string;
    strong?: boolean;
}): ReactNode {
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: 24,
                paddingTop: 2,
            }}
        >
            <LineSymbol name={icon} tintColor={color} size={strong ? 17 : 15} />
            <ThemedText
                variant="footnote"
                style={{ flexShrink: 1, color, fontWeight: strong ? "500" : undefined }}
            >
                {text}
            </ThemedText>
        </View>
    );
}

const TASK_ICONS: Record<
    string,
    { icon: SymbolViewProps["name"]; color: keyof typeof colors } | undefined
> = {
    Open: { icon: "circle", color: "info" },
    WIP: { icon: "play.circle", color: "warn" },
    Blocked: { icon: "nosign", color: "danger" },
    Pending: { icon: "pause.circle", color: "textSecondary" },
    Closed: { icon: "checkmark.circle", color: "ok" },
    Rejected: { icon: "minus.circle", color: "textSecondary" },
};

/** The task a message stands for: made in a project, and shown in the project's chat. */
export function taskOf(item: Item) {
    if (isUnsent(item) || item.taskId == null || item.isThreadReply) return null;
    const status = typeof item.taskStatus === "string" ? item.taskStatus : "";
    const label = typeof item.displayId === "string" ? item.displayId : "";
    const id = String(item.taskId);
    return {
        title: typeof item.bodyText === "string" ? item.bodyText : "",
        label,
        detail: [label, status].filter(Boolean).join(", "),
        ...(TASK_ICONS[status] ?? TASK_ICONS.Open!),
        open: () => openScreen({ screen: "task", id }),
    };
}

function TaskCard({
    title,
    detail,
    icon,
    color,
    open,
    onLongPress,
}: NonNullable<ReturnType<typeof taskOf>> & { onLongPress?: () => void }) {
    return (
        <Pressable
            onPress={open}
            onLongPress={onLongPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                minHeight: MIN_TOUCH,
                marginTop: spacing.xs,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: radius.card,
                borderCurve: "continuous",
                backgroundColor: pressed ? colors.fill2 : colors.fill,
            })}
        >
            <LineSymbol name={icon} tintColor={colors[color]} size={22} />
            <View style={{ flex: 1 }}>
                <ThemedText variant="secondary" style={{ color: colors.text, fontWeight: "500" }}>
                    {title}
                </ThemedText>
                <ThemedText variant="footnote">{detail}</ThemedText>
            </View>
            <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={16} />
        </Pressable>
    );
}
