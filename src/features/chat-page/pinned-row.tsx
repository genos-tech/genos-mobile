import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { MEDIA_ICON } from "@/components/media-icon";
import { type RowAction, spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { MarkedText } from "@/components/marked-text";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { messagePeek } from "@/features/peek/peek";
import { Peekable } from "@/features/peek/peekable";
import { useSafetyState } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, spacing, useLargeText } from "@/theme";
import type { Pin } from "@shared/chat-pins";
import { type ChatRow, messageLine } from "@shared/chat-row";
import { messageRoute } from "@shared/flags";
import { foldedSender } from "@shared/folding";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

const AVATAR = 40;
const GAP = 12;

/** One pinned message: who wrote what, and who pinned it. */
export const PinnedRow = memo(function PinnedRow({
    pin,
    times,
    now,
    fixed,
    onOpen,
    onUnpin,
    testPress,
}: {
    pin: Pin;
    times: Times;
    /** Any moment of the current day. */
    now: number;
    /** It cannot be unpinned, as in an archived chat. */
    fixed: boolean;
    onOpen: (message: Message) => void;
    onUnpin: (message: Message) => void;
    testPress?: string;
}) {
    const t = useMessages();
    const large = useLargeText();
    const { message, by } = pin;
    const sender = message.sender as
        | { userId?: string; userName?: string; avatarImgPath?: string }
        | null
        | undefined;
    const name = sender?.userName || t.chat.someone;
    const said = useSpokenEmoji();
    const safety = useSafetyState();
    // As in the chat, which a tap opens at this message.
    const blocked = safety && foldedSender(message, safety);
    const { text, media, marks }: Pick<ChatRow, "text" | "media" | "marks"> = blocked
        ? { text: format(t.safety.fold.preview, { name: blocked.name }), media: null }
        : messageLine(message, t.chats.row, { whole: true });
    const time = times.short(Date.parse(message.tsSent) || 0, now);
    const pinnedBy = by ? format(t.pinned.by, { name: by }) : t.pinned.byDeleted;
    const actions: RowAction[] = fixed
        ? []
        : [
              {
                  key: "unpin",
                  title: t.swipe.unpin,
                  icon: "pin.slash",
                  color: "info",
                  run: () => onUnpin(message),
              },
          ];
    return (
        <Swipe trailing={actions} testPress={testPress}>
            <Peekable peek={messagePeek(message)} path={messageRoute(message)} actions={actions}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={said([`${name}, ${time}`, text, pinnedBy].join(". "))}
                    {...spokenActions(...actions)}
                    onPress={() => onOpen(message)}
                    style={({ pressed }) => ({
                        flexDirection: large ? "column" : "row",
                        gap: large ? spacing.xs : GAP,
                        paddingVertical: GAP,
                        paddingHorizontal: spacing.md,
                        backgroundColor: pressed ? colors.fill : colors.background,
                    })}
                >
                    <Avatar
                        name={name}
                        size={AVATAR}
                        userId={sender?.userId}
                        path={sender?.avatarImgPath}
                    />
                    <View style={{ flex: large ? undefined : 1, gap: 2 }}>
                        <View
                            style={{
                                flexDirection: large ? "column" : "row",
                                alignItems: large ? "flex-start" : "baseline",
                                columnGap: spacing.sm,
                            }}
                        >
                            <ThemedText
                                numberOfLines={large ? undefined : 1}
                                style={{ flexShrink: 1, fontWeight: "500" }}
                            >
                                {name}
                            </ThemedText>
                            <ThemedText
                                variant="footnote"
                                style={{
                                    flexShrink: 0,
                                    color: colors.textTertiary,
                                    fontVariant: ["tabular-nums"],
                                }}
                            >
                                {time}
                            </ThemedText>
                        </View>
                        <View style={{ flexDirection: "row", gap: 6 }}>
                            {media ? (
                                <LineSymbol
                                    name={MEDIA_ICON[media]}
                                    tintColor={colors.textSecondary}
                                    size={17}
                                    style={{ marginTop: 2 }}
                                />
                            ) : null}
                            <MarkedText
                                marks={marks}
                                variant="secondary"
                                numberOfLines={large ? 6 : 3}
                                style={{ flexShrink: 1, color: colors.text }}
                                text={text}
                            />
                        </View>
                        <ThemedText variant="footnote" style={{ paddingTop: 2 }}>
                            {pinnedBy}
                        </ThemedText>
                    </View>
                    <View
                        style={{
                            position: "absolute",
                            bottom: 0,
                            end: 0,
                            start: large ? 0 : spacing.md + AVATAR + GAP,
                            height: StyleSheet.hairlineWidth,
                            backgroundColor: colors.separator,
                        }}
                    />
                </Pressable>
            </Peekable>
        </Swipe>
    );
});
