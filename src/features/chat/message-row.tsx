import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo, type ReactNode, useMemo } from "react";
import { type AccessibilityActionEvent, Pressable, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
import { bodyOf, plainText, readBody } from "@shared/body";
import { format } from "@shared/format";
import type { Message, Unsent } from "@shared/messages";
import { noticeOf } from "@shared/notice";

import { MessageBody, targetOf } from "./message-body";

const AVATAR = 36;

export type Item = Message | Unsent;
export const isUnsent = (item: Item): item is Unsent => "correlationId" in item;
export const sentAt = (item: Item): number =>
    isUnsent(item) ? item.createdAt : Date.parse(item.tsSent) || 0;

/** The person signed in, as the sender of what is still on its way. */
export interface Me {
    userId: string;
    name: string;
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
    /** Only for one that was not sent. */
    onNotSent: (item: Unsent, text: string) => void;
}

/** Drawn again only when its own message changes, or the day, the language or the connection. */
export const MessageRow = memo(function MessageRow(props: RowProps) {
    const { item, day, isNew } = props;
    const t = useMessages();
    const notice = isUnsent(item) ? null : noticeOf(item, t.chats.row.notices);
    return (
        // One view: the list is upside down and would reverse the order of loose parts.
        <View>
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
            {notice ? <Notice {...notice} /> : <Content {...props} />}
        </View>
    );
});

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

const senderOf = (item: Item, me: Me) => {
    const sender = isUnsent(item)
        ? { userId: me.userId, userName: me.name }
        : (item.sender as { userId?: string; userName?: string } | null);
    return { name: sender?.userName ?? "", mine: sender?.userId === me.userId };
};

function Content({ item, me, times, offline, onNotSent }: RowProps) {
    const t = useMessages();
    const large = useLargeText();
    const unsent = isUnsent(item) ? item : null;
    const failed = unsent?.failed === true;
    const { name, mine } = senderOf(item, me);
    const shownName = name || t.chat.someone;
    const task = taskOf(item);

    const { blocks, text, opens } = useMemo(() => {
        const read = task
            ? []
            : readBody(isUnsent(item) ? item.body : bodyOf(item), t.chats.row.refs);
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
            opens: runs.flatMap((run) => {
                const open = targetOf(run);
                return open ? [{ name: run.text, open }] : [];
            }),
        };
    }, [item, task, t]);

    const time = times.clock(sentAt(item));
    const edited = !unsent && !!(item as Message).editedAt;
    const waiting = unsent && !failed && offline ? t.chat.waiting : null;
    const spoken = [
        [shownName, time, edited && t.chat.edited].filter(Boolean).join(", "),
        task ? [task.title, task.detail].join(", ") : text,
        failed ? t.chat.notSent : waiting,
    ];
    // The whole message is one stop for VoiceOver; what can be opened in it is an action.
    const actions = [
        ...(task ? [{ name: format(t.chat.openTask, { id: task.label }), open: task.open }] : []),
        ...opens.map(({ name: label, open }) => ({
            name: format(t.chat.openLink, { name: label }),
            open,
        })),
        // Two links can have the same words.
    ].map((one, index) => ({ label: one.name, open: one.open, name: `open-${index}` }));
    const act = ({ nativeEvent }: AccessibilityActionEvent) => {
        if (nativeEvent.actionName !== "activate") {
            return actions.find((one) => one.name === nativeEvent.actionName)?.open();
        }
        if (unsent && failed) onNotSent(unsent, text);
        else if (actions.length === 1) actions[0]!.open();
    };

    return (
        <View
            accessible
            accessibilityLabel={spoken.filter(Boolean).join(". ")}
            accessibilityActions={[
                ...(failed || actions.length === 1 ? [{ name: "activate" }] : []),
                ...actions.map((one) => ({ name: one.name, label: one.label })),
            ]}
            onAccessibilityAction={act}
            style={{
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : 10,
                paddingVertical: 7,
                paddingHorizontal: spacing.md,
            }}
        >
            <Avatar name={shownName} size={AVATAR} />
            <View style={{ flex: large ? undefined : 1 }}>
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: large ? "wrap" : "nowrap",
                        alignItems: "baseline",
                        columnGap: spacing.sm,
                    }}
                >
                    <ThemedText
                        variant="secondary"
                        numberOfLines={large ? undefined : 1}
                        style={{
                            flexShrink: 1,
                            fontWeight: "600",
                            color: mine ? colors.accentText : colors.text,
                        }}
                    >
                        {shownName}
                    </ThemedText>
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
                </View>
                {task ? (
                    <TaskCard {...task} />
                ) : (
                    <View style={{ opacity: unsent && !failed ? 0.62 : 1 }}>
                        <MessageBody blocks={blocks} />
                    </View>
                )}
                {waiting ? (
                    <State icon="clock" color={colors.textSecondary} text={waiting} />
                ) : null}
                {unsent && failed ? (
                    <Pressable
                        onPress={() => onNotSent(unsent, text)}
                        hitSlop={10}
                        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                    >
                        <State
                            icon="exclamationmark.circle.fill"
                            color={colors.danger}
                            text={t.chat.notSent}
                            strong
                        />
                    </Pressable>
                ) : null}
            </View>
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
            <SymbolView name={icon} tintColor={color} size={strong ? 17 : 15} />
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
function taskOf(item: Item) {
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

function TaskCard({ title, detail, icon, color, open }: NonNullable<ReturnType<typeof taskOf>>) {
    return (
        <Pressable
            onPress={open}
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
            <SymbolView name={icon} tintColor={colors[color]} size={22} />
            <View style={{ flex: 1 }}>
                <ThemedText variant="secondary" style={{ color: colors.text, fontWeight: "500" }}>
                    {title}
                </ThemedText>
                <ThemedText variant="footnote">{detail}</ThemedText>
            </View>
            <SymbolView name="chevron.forward" tintColor={colors.textTertiary} size={16} />
        </Pressable>
    );
}
