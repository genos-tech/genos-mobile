import { Pressable, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import type { ThreadSummary } from "@shared/messages";
import type { ReactionGroup } from "@shared/reactions";

const CHIP = 30;
/** The chips look smaller than a finger; the space around them counts too. */
const AROUND = { top: 7, bottom: 7, left: 3, right: 3 };
const FACE = 22;

/** One capsule for each emoji. A tap adds the person's own reaction or takes it back. */
export function Reactions({
    groups,
    onPress,
    onLongPress,
}: {
    groups: ReactionGroup[];
    onPress: (emoji: string) => void;
    /** Shows who gave it. */
    onLongPress: (emoji: string) => void;
}) {
    return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {groups.map(({ emoji, count, mine }) => (
                <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={`${emoji} ${count}`}
                    accessibilityState={{ selected: mine }}
                    hitSlop={AROUND}
                    onPress={() => onPress(emoji)}
                    onLongPress={() => onLongPress(emoji)}
                    style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        minHeight: CHIP,
                        paddingHorizontal: 10,
                        borderRadius: CHIP / 2,
                        borderCurve: "continuous",
                        backgroundColor: mine ? colors.accentSubtle : colors.fill,
                        opacity: pressed ? 0.6 : 1,
                    })}
                >
                    <EmojiGlyph value={emoji} size={13} />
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
                </Pressable>
            ))}
        </View>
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
        <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={onPress}
            onLongPress={onLongPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                columnGap: spacing.sm,
                minHeight: CHIP,
                marginTop: spacing.xs,
                opacity: pressed ? 0.6 : 1,
            })}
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
        </Pressable>
    );
}
