import { useState } from "react";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { Comes, useChanged } from "@/components/moves";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { format } from "@shared/format";
import type { ThreadSummary } from "@shared/messages";
import type { ReactionGroup } from "@shared/reactions";

const CHIP = 30;
/** The chips look smaller than a finger; the space around them counts too. */
const AROUND = { top: 7, bottom: 7, left: 3, right: 3 };
const FACE = 22;

/**
 * One capsule for each emoji. A tap adds the person's own reaction or takes it back. The last one
 * opens the picker, as on the web: holding the message must not be the only way there.
 */
export function Reactions({
    groups,
    onPress,
    onLongPress,
    onAdd,
}: {
    groups: ReactionGroup[];
    onPress: (emoji: string) => void;
    /** Shows who gave it. */
    onLongPress: (emoji: string) => void;
    /** Chooses one from all of them. Left out where none can be given. */
    onAdd?: () => void;
}) {
    const t = useMessages();
    /** Those that were there when the message came on the screen do not move. */
    const [before] = useState(() => new Set(groups.map(({ emoji }) => emoji)));
    if (!groups.length) return null;
    return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {groups.map((group) => (
                <Comes key={group.emoji} how="pop" on={!before.has(group.emoji)}>
                    <Chip
                        {...group}
                        onPress={() => onPress(group.emoji)}
                        onLongPress={() => onLongPress(group.emoji)}
                    />
                </Comes>
            ))}
            {onAdd ? (
                <Press
                    accessibilityRole="button"
                    accessibilityLabel={t.reactions.add}
                    hitSlop={AROUND}
                    onPress={onAdd}
                    style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 2,
                        minHeight: CHIP,
                        minWidth: MIN_TOUCH,
                        paddingHorizontal: 10,
                        borderRadius: CHIP / 2,
                        borderCurve: "continuous",
                        backgroundColor: colors.fill,
                    }}
                >
                    <LineSymbol name="face.smiling" tintColor={colors.textSecondary} size={17} />
                    <LineSymbol name="plus" tintColor={colors.textSecondary} size={10} />
                </Press>
            ) : null}
        </View>
    );
}

function Chip({
    emoji,
    count,
    mine,
    onPress,
    onLongPress,
}: ReactionGroup & { onPress: () => void; onLongPress: () => void }) {
    const counted = useChanged(count);
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={`${emoji} ${count}`}
            accessibilityState={{ selected: mine }}
            hitSlop={AROUND}
            onPress={onPress}
            onLongPress={onLongPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                minHeight: CHIP,
                // A team's picture fills its square, and would touch the edges at large text.
                paddingVertical: 3,
                paddingHorizontal: 10,
                borderRadius: CHIP / 2,
                borderCurve: "continuous",
                backgroundColor: mine ? colors.accentSubtle : colors.fill,
            }}
        >
            <EmojiGlyph value={emoji} size={13} />
            <Comes key={count} how="tick" on={counted}>
                <ThemedText
                    variant="footnote"
                    style={{
                        fontWeight: "500",
                        fontVariant: ["tabular-nums"],
                        color: mine ? colors.accentText : colors.textSecondary,
                    }}
                >
                    {count}
                </ThemedText>
            </Comes>
        </Press>
    );
}

/** Who answered, how often and when. Opens the thread. */
export function Replies({
    count,
    thread,
    last,
    onPress,
    onLongPress,
}: {
    count: number;
    thread: ThreadSummary | undefined;
    last: string | null;
    onPress: () => void;
    onLongPress: () => void;
}) {
    const t = useMessages();
    return (
        <Press
            accessibilityRole="button"
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={onPress}
            onLongPress={onLongPress}
            style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                alignContent: "center",
                columnGap: spacing.sm,
                minHeight: CHIP,
                marginTop: spacing.xs,
            }}
        >
            {thread?.people.length ? (
                <View style={{ flexDirection: "row" }}>
                    {thread.people.map((name, index) => (
                        <View key={index} style={{ marginStart: index ? -6 : 0 }}>
                            <Avatar name={name || t.chat.someone} size={FACE} />
                        </View>
                    ))}
                </View>
            ) : null}
            <ThemedText
                variant="secondary"
                style={{ fontWeight: "500", color: colors.accentText }}
            >
                {format(t.chat.thread.replies, { count })}
            </ThemedText>
            {last ? (
                <ThemedText variant="footnote" style={{ color: colors.textTertiary }}>
                    {format(t.chat.thread.last, { time: last })}
                </ThemedText>
            ) : null}
        </Press>
    );
}
