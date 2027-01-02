import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { MEDIA_ICON } from "@/components/media-icon";
import { ChangingSymbol } from "@/components/moves";
import { Press } from "@/components/press";
import { type RowAction, spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { MarkedText } from "@/components/marked-text";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { messagePeek } from "@/features/peek/peek";
import { Peekable } from "@/features/peek/peekable";
import { useSafetyState } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { colors, icons, MIN_TOUCH, spacing, useLargeText } from "@/theme";
import { type ChatRow, messageLine } from "@shared/chat-row";
import { messageRoute } from "@shared/flags";
import { foldedSender } from "@shared/folding";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

const AVATAR = 48;
const LARGE_AVATAR = 64;
const GAP = 12;
const CHECK = 25;

/** One flagged message: who wrote what, where, and the check that says it is done. */
export const FlaggedRow = memo(function FlaggedRow({
    id,
    message,
    chat,
    done,
    remindAt,
    times,
    now,
    onOpen,
    onMark,
    onRemind,
    testPress,
}: {
    id: string;
    /** Null until it is on the device. */
    message: Message | null;
    /** The name of its chat, or null when the list does not have it. */
    chat: string | null;
    done: boolean;
    remindAt: number | null;
    times: Times;
    /** Any moment of the current day. */
    now: number;
    onOpen: (message: Message) => void;
    onMark: (id: string, done: boolean) => void;
    onRemind: (id: string) => void;
    testPress?: string;
}) {
    const t = useMessages();
    const large = useLargeText();
    const said = useSpokenEmoji();
    const scale = Math.max(1, useWindowDimensions().fontScale);
    const sender = message?.sender as
        | { userId?: string; userName?: string; avatarImgPath?: string }
        | null
        | undefined;
    const writer = sender?.userName;
    const name = message ? writer || t.chat.someone : "";
    const safety = useSafetyState();
    const blocked = message && safety ? foldedSender(message, safety) : null;
    const { text, media, marks }: Pick<ChatRow, "text" | "media" | "marks"> = blocked
        ? { text: format(t.safety.fold.preview, { name: blocked.name }), media: null }
        : message
          ? messageLine(message, t.chats.row)
          : { text: t.flagged.notHere, media: null };
    const time = message ? times.short(Date.parse(message.tsSent) || 0, now) : "";
    const remind = remindAt === null ? null : times.ahead(remindAt, now);
    // In a direct chat both names are the same.
    const place = chat && chat !== name ? chat : null;
    const spoken = [
        done && t.flagged.done,
        [name, place].filter(Boolean).join(", "),
        text,
        time,
        remind && format(t.chat.reminderSet, { time: remind }),
    ];
    const leading: RowAction[] = [
        done
            ? {
                  key: "reopen",
                  title: t.swipe.reopen,
                  icon: "arrow.uturn.backward",
                  color: "accentText",
                  run: () => onMark(id, false),
              }
            : {
                  key: "done",
                  title: t.swipe.done,
                  icon: icons.done,
                  color: "ok",
                  run: () => onMark(id, true),
              },
    ];
    const trailing: RowAction[] = done
        ? []
        : [
              {
                  key: "remind",
                  title: t.swipe.remind,
                  icon: "bell",
                  color: "accentText",
                  run: () => onRemind(id),
              },
          ];
    return (
        <Swipe leading={leading} trailing={trailing} testPress={testPress}>
            <Peekable
                peek={message ? messagePeek(message) : null}
                path={message ? messageRoute(message) : ""}
                actions={[...leading, ...trailing]}
            >
                <View
                    style={{
                        flexDirection: "row",
                        backgroundColor: colors.background,
                        borderBottomWidth: large ? StyleSheet.hairlineWidth : 0,
                        borderBottomColor: colors.separator,
                    }}
                >
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={said(spoken.filter(Boolean).join(". "))}
                        {...spokenActions(...leading, ...trailing)}
                        disabled={!message}
                        onPress={() => message && onOpen(message)}
                        style={({ pressed }) => ({
                            flex: 1,
                            flexDirection: large ? "column" : "row",
                            gap: large ? spacing.xs : GAP,
                            paddingVertical: GAP,
                            paddingStart: spacing.md,
                            backgroundColor: pressed ? colors.fill : undefined,
                            opacity: done ? 0.5 : 1,
                        })}
                    >
                        <Avatar
                            name={name}
                            size={large ? LARGE_AVATAR : AVATAR}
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
                                {name ? (
                                    <ThemedText
                                        numberOfLines={large ? undefined : 1}
                                        style={{ flexShrink: 1, fontWeight: "500" }}
                                    >
                                        {name}
                                    </ThemedText>
                                ) : null}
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
                            {place ? (
                                <ThemedText
                                    variant="footnote"
                                    numberOfLines={large ? undefined : 1}
                                >
                                    {place}
                                </ThemedText>
                            ) : null}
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
                                    style={{
                                        flexShrink: 1,
                                        color: message ? colors.text : colors.textSecondary,
                                    }}
                                    text={text}
                                />
                            </View>
                            {remind ? (
                                <View
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 6,
                                        paddingTop: 2,
                                    }}
                                >
                                    <SymbolView
                                        name="bell.fill"
                                        tintColor={colors.warn}
                                        size={14 * scale}
                                    />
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
                                </View>
                            ) : null}
                        </View>
                    </Pressable>
                    <Press
                        accessibilityRole="button"
                        accessibilityLabel={said(
                            format(done ? t.flagged.reopen : t.flagged.markDone, {
                                name: name || text,
                            })
                        )}
                        onPress={() => {
                            haptics.selection();
                            onMark(id, !done);
                        }}
                        style={{
                            width: MIN_TOUCH + spacing.md,
                            minHeight: MIN_TOUCH,
                            paddingTop: GAP,
                            alignItems: "center",
                        }}
                    >
                        <ChangingSymbol
                            name={done ? icons.doneFilled : "circle"}
                            tintColor={done ? colors.ok : colors.textTertiary}
                            size={CHECK}
                        />
                    </Press>
                    {large ? null : (
                        <View
                            style={{
                                position: "absolute",
                                bottom: 0,
                                end: 0,
                                start: spacing.md + AVATAR + GAP,
                                height: StyleSheet.hairlineWidth,
                                backgroundColor: colors.separator,
                            }}
                        />
                    )}
                </View>
            </Peekable>
        </Swipe>
    );
});
