import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { memo } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, radius, spacing, useLargeText } from "@/theme";
import type { MediaKind } from "@shared/body";
import { chatRow } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import { format } from "@shared/format";

const AVATAR = 48;
const LARGE_AVATAR = 64;
const GAP = 12;

const MEDIA_ICON: Record<MediaKind, SymbolViewProps["name"]> = {
    image: "photo",
    gif: "photo",
    video: "video",
    audio: "waveform",
    file: "doc",
    table: "tablecells",
    diagram: "flowchart",
};

/** Drawn again only when its own chat, the day or the language changes. */
export const ChatListRow = memo(function ChatListRow({
    chat,
    userId,
    times,
    now,
    onOpen,
}: {
    chat: Chat;
    userId: string;
    times: Times;
    /** Any moment of the current day. */
    now: number;
    onOpen: (chatId: string) => void;
}) {
    const t = useMessages();
    const large = useLargeText();
    const row = chatRow(chat, userId, t.chats.row);
    const unread = row.unread !== null;
    const time = row.at === null ? "" : times.short(row.at, now);
    const line = row.from
        ? format(t.chats.row.said, { name: row.from, text: row.text })
        : row.text;

    const spoken = [
        row.name,
        row.unread && format(t.chats.row.unread, { count: row.unread }),
        row.mentioned && t.chats.row.mentioned,
        row.text && line,
        time,
    ];
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={spoken.filter(Boolean).join(". ")}
            onPress={() => onOpen(chat.id)}
            style={({ pressed }) => ({
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : GAP,
                paddingStart: spacing.md,
                paddingTop: large ? GAP : 0,
                backgroundColor: pressed ? colors.fill : colors.background,
            })}
        >
            <View style={{ paddingTop: large ? 0 : GAP }}>
                <Avatar name={row.name} kind={row.kind} size={large ? LARGE_AVATAR : AVATAR} />
            </View>
            <View
                style={{
                    flex: large ? undefined : 1,
                    gap: 2,
                    paddingTop: large ? 0 : GAP,
                    paddingBottom: GAP,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <View
                    style={{
                        flexDirection: large ? "column" : "row",
                        alignItems: large ? "flex-start" : "baseline",
                        gap: large ? 0 : spacing.sm,
                    }}
                >
                    <ThemedText
                        numberOfLines={large ? undefined : 1}
                        style={{
                            flex: large ? undefined : 1,
                            fontWeight: unread ? "700" : "500",
                        }}
                    >
                        {row.name}
                    </ThemedText>
                    <ThemedText
                        variant="footnote"
                        style={{
                            color: unread ? colors.accentText : colors.textTertiary,
                            fontVariant: ["tabular-nums"],
                        }}
                    >
                        {time}
                    </ThemedText>
                </View>
                <View
                    style={{
                        flexDirection: large ? "column" : "row",
                        alignItems: "flex-start",
                        gap: large ? spacing.xs : GAP,
                    }}
                >
                    {row.media ? (
                        <SymbolView
                            name={MEDIA_ICON[row.media]}
                            tintColor={colors.textSecondary}
                            size={17}
                            style={{ marginTop: 2, marginEnd: large ? 0 : spacing.xs - GAP }}
                        />
                    ) : null}
                    <ThemedText
                        variant="secondary"
                        numberOfLines={2}
                        style={{
                            flex: large ? undefined : 1,
                            color: unread ? colors.text : colors.textSecondary,
                        }}
                    >
                        {line}
                    </ThemedText>
                    {unread ? <Badge label={row.unread ?? ""} mentioned={row.mentioned} /> : null}
                </View>
            </View>
        </Pressable>
    );
});

function Badge({ label, mentioned }: { label: string; mentioned: boolean }) {
    // It grows with its number, and one digit stays in a circle.
    const size = 20 * Math.max(1, useWindowDimensions().fontScale);
    return (
        <View
            style={{
                minWidth: size,
                minHeight: size,
                paddingHorizontal: 6,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.accent,
            }}
        >
            <ThemedText
                variant="caption"
                style={{
                    fontWeight: "600",
                    color: colors.onAccent,
                    fontVariant: ["tabular-nums"],
                }}
            >
                {mentioned ? `@ ${label}` : label}
            </ThemedText>
        </View>
    );
}
