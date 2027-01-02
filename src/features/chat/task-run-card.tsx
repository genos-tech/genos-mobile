/**
 * The tasks an AI app made one after another in a project's chat, as one card (`task-runs.ts`):
 * who made them and through what, how many, and each one a tap away. Held, a task has the menu of
 * its message.
 */
import { SymbolView } from "expo-symbols";
import { useRef } from "react";
import { type HostInstance, Keyboard, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { CardRow } from "@/components/rows";
import { firstFew, ShowMoreRow } from "@/components/show-more-row";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { useIsPinned } from "@/features/chat-page/use-pins";
import { useFlagMark } from "@/features/flags/use-flags";
import { Face } from "@/features/people/face";
import { statusWord } from "@/features/tasks/status";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";
import { VIA_APP_NAMES, writtenBy } from "@shared/via-app";

import { useIsHeld, useRow } from "./held";
import { AVATAR, GROUP_GAP, type Me, RowHeads, senderOf, taskOf } from "./message-row";
import type { TaskRun } from "./task-runs";

/** As many show before the card is opened. */
const FEW = 3;
const ICON = 18;

export function TaskRunCard({
    run,
    me,
    times,
    day,
    open,
    onToggle,
    onMenu,
}: {
    run: TaskRun;
    me: Me;
    times: Times;
    /** The heading of a new day above it. */
    day: string | null;
    open: boolean;
    onToggle: () => void;
    onMenu: (message: Message) => void;
}) {
    const t = useMessages();
    const large = useLargeText();
    const newest = run.messages[run.messages.length - 1]!;
    const { name, mine, userId, personId, picture } = senderOf(newest, me);
    const sender = name || t.chat.someone;
    const app = writtenBy(newest.metadata);
    const time = times.clock(Date.parse(newest.tsSent));
    // Closed, it shows the newest ones: what was just made is not behind "Show all".
    const { shown, more } = firstFew([...run.messages].reverse(), open, FEW);
    const rows = [...shown].reverse();
    const title = format(t.chat.newTasks, { count: run.messages.length });
    const via = app ? format(t.inbox.words.said.via, { app: VIA_APP_NAMES[app] }) : null;
    return (
        <View>
            <RowHeads day={day} isNew={run.isNew} />
            <View style={{ paddingTop: GROUP_GAP, paddingBottom: spacing.xs }}>
                <View
                    style={{
                        flexDirection: large ? "column" : "row",
                        gap: large ? spacing.xs : 10,
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.xs,
                    }}
                >
                    {personId ? (
                        <Face name={sender} size={AVATAR} userId={personId} path={picture} />
                    ) : (
                        <Avatar name={sender} size={AVATAR} userId={userId} path={picture} />
                    )}
                    <View
                        accessible
                        accessibilityRole="header"
                        accessibilityLabel={[sender, time, via, title].filter(Boolean).join(", ")}
                        style={{ flex: large ? undefined : 1 }}
                    >
                        <View
                            style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                alignItems: "baseline",
                                columnGap: spacing.sm,
                            }}
                        >
                            <ThemedText
                                variant="secondary"
                                style={{
                                    fontWeight: "600",
                                    color: mine ? colors.accentText : colors.text,
                                }}
                            >
                                {sender}
                            </ThemedText>
                            <ThemedText
                                variant="footnote"
                                style={{
                                    color: colors.textTertiary,
                                    fontVariant: ["tabular-nums"],
                                }}
                            >
                                {time}
                            </ThemedText>
                            {app && via ? (
                                <View
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        alignSelf: "center",
                                        gap: spacing.xs,
                                    }}
                                >
                                    <ViaAppMark app={app} spoken />
                                    <ThemedText
                                        variant="footnote"
                                        style={{ color: colors.textTertiary }}
                                    >
                                        {via}
                                    </ThemedText>
                                </View>
                            ) : null}
                        </View>
                        <ThemedText style={{ fontWeight: "500" }}>{title}</ThemedText>
                    </View>
                </View>
                {rows.map((message, index) => (
                    <TaskLine
                        key={message.id}
                        message={message}
                        times={times}
                        first={index === 0}
                        last={!more && index === rows.length - 1}
                        onMenu={onMenu}
                    />
                ))}
                {more ? (
                    <ShowMoreRow
                        count={run.messages.length}
                        list={title}
                        open={open}
                        first={false}
                        last
                        onSheet
                        onPress={onToggle}
                    />
                ) : null}
            </View>
        </View>
    );
}

function TaskLine({
    message,
    times,
    first,
    last,
    onMenu,
}: {
    message: Message;
    times: Times;
    first: boolean;
    last: boolean;
    onMenu: (message: Message) => void;
}) {
    const t = useMessages();
    const scale = useIconScale();
    const large = useLargeText();
    const task = taskOf(message)!;
    const status = typeof message.taskStatus === "string" ? message.taskStatus : "";
    const row = useRef<HostInstance>(null);
    useRow(message.id, row, false);
    const held = useIsHeld(message.id);
    const flag = useFlagMark(message.id, times);
    const pinned = useIsPinned(message);
    const replies = Number(message.replyCount ?? 0) || 0;
    const detail = [task.label, status ? statusWord(status, t) : ""].filter(Boolean).join(", ");
    const label = [
        task.title,
        detail,
        replies ? format(t.chat.thread.replies, { count: replies }) : null,
        pinned ? t.pinned.mark : null,
        flag ? t.chat.flagged : null,
    ];
    const menu = () => onMenu(message);
    return (
        <View ref={row} collapsable={false} style={{ opacity: held ? 0 : 1 }}>
            <CardRow
                first={first}
                last={last}
                // On the plain ground of a chat a card needs the darker one.
                onSheet
                indent={ICON * scale + spacing.sm}
                label={label.filter(Boolean).join(", ")}
                onPress={() => {
                    // The first tap beside the field only puts the keyboard away.
                    if (Keyboard.isVisible()) return Keyboard.dismiss();
                    task.open();
                }}
                onLongPress={menu}
                spoken={{
                    accessibilityActions: [{ name: "menu", label: t.chat.menu }],
                    onAccessibilityAction: ({ nativeEvent }) =>
                        nativeEvent.actionName === "menu" ? menu() : task.open(),
                }}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    minHeight: MIN_TOUCH,
                    paddingVertical: spacing.sm,
                }}
            >
                <View style={{ width: ICON * scale, alignItems: "center" }}>
                    <SymbolView
                        name={task.icon}
                        tintColor={colors[task.color]}
                        size={ICON * scale}
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <ThemedText
                        variant="secondary"
                        numberOfLines={large ? 4 : 2}
                        style={{ color: colors.text }}
                    >
                        {task.title}
                    </ThemedText>
                    <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                        {detail}
                    </ThemedText>
                </View>
                {pinned ? (
                    <SymbolView
                        name="pin.fill"
                        tintColor={colors.textTertiary}
                        size={13 * scale}
                    />
                ) : null}
                {flag ? (
                    <SymbolView name="flag.fill" tintColor={colors.flag} size={13 * scale} />
                ) : null}
                {replies ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                        <SymbolView
                            name="bubble.left"
                            tintColor={colors.textSecondary}
                            size={14 * scale}
                        />
                        <ThemedText variant="footnote">{replies}</ThemedText>
                    </View>
                ) : null}
            </CardRow>
        </View>
    );
}
