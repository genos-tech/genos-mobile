/**
 * The tasks and the note that belong to a message, under it and its replies. A heading says where
 * they are from; a task's name comes first and its number after it.
 */
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { View } from "react-native";

import { CardRow } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { StatusIcon, statusWord } from "@/features/tasks/status";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";
import type { ThreadNote, ThreadTask } from "@shared/thread-links";

const ICON = 18;

export function ThreadLinkRows({ tasks, note }: { tasks: ThreadTask[]; note: ThreadNote | null }) {
    const t = useMessages();
    const scale = useIconScale();
    if (!tasks.length && !note) return null;
    const untitled = t.chat.thread.untitled;
    return (
        <View style={{ paddingVertical: spacing.sm }}>
            <ThemedText
                accessibilityRole="header"
                variant="footnote"
                style={{
                    fontWeight: "600",
                    paddingHorizontal: spacing.md,
                    paddingBottom: spacing.xs,
                }}
            >
                {t.chat.thread.fromMessage}
            </ThemedText>
            {tasks.map((task, index) => (
                <LinkRow
                    key={task.id}
                    first={index === 0}
                    last={!note && index === tasks.length - 1}
                    icon={<StatusIcon status={task.status} size={ICON * scale} />}
                    label={`${t.chat.thread.openTask}: ${task.title || untitled}, ${task.displayId}, ${statusWord(task.status, t)}`}
                    onPress={() => openScreen({ screen: "task", id: task.id })}
                >
                    {`${task.title || untitled}  `}
                    <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                        {task.displayId}
                    </ThemedText>
                </LinkRow>
            ))}
            {note ? (
                <LinkRow
                    first={!tasks.length}
                    last
                    icon={
                        <SymbolView
                            name="doc.text"
                            tintColor={colors.textSecondary}
                            size={ICON * scale}
                        />
                    }
                    label={`${t.chat.thread.openNote}: ${note.title || untitled}`}
                    onPress={() => openScreen({ screen: "note", id: note.id, kind: "chat" })}
                >
                    {note.title || untitled}
                </LinkRow>
            ) : null}
        </View>
    );
}

function LinkRow({
    first,
    last,
    icon,
    label,
    onPress,
    children,
}: {
    first: boolean;
    last: boolean;
    icon: ReactNode;
    label: string;
    onPress: () => void;
    children: ReactNode;
}) {
    const scale = useIconScale();
    const large = useLargeText();
    return (
        <CardRow
            first={first}
            last={last}
            // On the plain ground of a chat a card needs the darker one.
            onSheet
            indent={ICON * scale + spacing.sm}
            label={label}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                minHeight: MIN_TOUCH,
                paddingVertical: spacing.sm,
            }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>{icon}</View>
            <ThemedText
                variant="secondary"
                numberOfLines={large ? 4 : 2}
                style={{ flex: 1, color: colors.text }}
            >
                {children}
            </ThemedText>
            <SymbolView name="chevron.forward" tintColor={colors.textTertiary} size={12 * scale} />
        </CardRow>
    );
}
