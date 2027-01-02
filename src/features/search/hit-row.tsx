import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { MarkedText } from "@/components/marked-text";
import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { chatPicture } from "@/features/pictures/use-picture";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, spacing, useLargeText } from "@/theme";
import { chatName, kindName, partnerId } from "@shared/chat-row";
import { type Chat, ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { Hit } from "@shared/search";

const AVATAR = 48;
const PERSON = 36;
const GAP = 12;
const MARK = 14;

/** Opens the chat at the message, the thread at the reply, or the task it is a comment of. */
export function openHit({ channelId, messageId, rootId, taskId }: Hit): void {
    if (taskId) return router.push(`/task/${taskId}`);
    const place = rootId ? `/chat/${channelId}/thread/${rootId}` : `/chat/${channelId}`;
    router.push(messageId ? `${place}?messageId=${messageId}` : place);
}

/** One message that was found: where it is, who wrote it, and the words around the find. */
export const HitRow = memo(function HitRow({
    hit,
    chat,
    inChat,
    userId,
    times,
    now,
}: {
    hit: Hit;
    /** Null when the list does not have it. */
    chat: Chat | null;
    /** Only one chat is searched, so its name would say nothing. */
    inChat: boolean;
    userId: string;
    times: Times;
    now: number;
}) {
    const t = useMessages();
    const large = useLargeText();
    const readOut = useSpokenEmoji();
    const mark = MARK * Math.max(1, useWindowDimensions().fontScale);
    const { sender, parts } = hit;
    const place = chat ? chatName(chat, userId, t.chats.row) : (hit.title ?? t.chats.row.unnamed);
    const mine = sender?.userId === userId;
    const direct = chat?.kind === ChatKind.direct;
    // The first word is enough next to the name of the chat, as in the list of chats.
    const said = !sender
        ? null
        : mine
          ? t.chats.row.you
          : direct && sender.userId === partnerId(chat)
            ? null
            : sender.name.split(/\s/)[0] || t.chat.someone;
    const title = inChat && sender ? sender.name || t.chat.someone : place;
    const from = inChat ? null : said;
    const line = parts.map((part) => part.text).join("");
    const time = hit.at ? times.short(hit.at, now) : "";
    const kind = chat && kindName(chat.kind);
    const spoken = [
        title,
        !inChat && kind ? t.chats.row.kinds[kind] : null,
        from ? format(t.chats.row.said, { name: from, text: line }) : line,
        hit.rootId && t.search.inThread,
        time,
    ];
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={readOut(spoken.filter(Boolean).join(". "))}
            onPress={() => openHit(hit)}
            style={({ pressed }) => ({
                flexDirection: large ? "column" : "row",
                gap: large ? spacing.xs : GAP,
                paddingStart: spacing.md,
                paddingTop: GAP,
                backgroundColor: pressed ? colors.fill : colors.background,
            })}
        >
            <Avatar
                name={title}
                kind={
                    direct || (inChat && sender)
                        ? "person"
                        : chat?.kind === ChatKind.project
                          ? "project"
                          : "group"
                }
                size={inChat ? PERSON : AVATAR}
                mark={!(inChat && sender) && kind && kind !== "direct" ? kind : undefined}
                {...(inChat && sender ? { userId: sender.userId } : chatPicture(chat))}
            />
            <View
                style={{
                    flex: large ? undefined : 1,
                    gap: 2,
                    paddingBottom: GAP,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <View
                    style={{
                        flexDirection: large ? "column" : "row",
                        alignItems: large ? "flex-start" : "center",
                        gap: large ? 0 : spacing.sm,
                    }}
                >
                    <ThemedText
                        numberOfLines={large ? undefined : 1}
                        style={{ flex: large ? undefined : 1, fontWeight: "500" }}
                    >
                        {title}
                    </ThemedText>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                        {hit.rootId ? (
                            <SymbolView
                                testID="mark-thread"
                                name="arrowshape.turn.up.backward"
                                tintColor={colors.textTertiary}
                                size={mark}
                            />
                        ) : null}
                        <ThemedText
                            variant="footnote"
                            style={{ color: colors.textTertiary, fontVariant: ["tabular-nums"] }}
                        >
                            {time}
                        </ThemedText>
                    </View>
                </View>
                <MarkedText
                    marks={hit.marks}
                    variant="secondary"
                    numberOfLines={large ? undefined : 2}
                    text={[
                        ...(from
                            ? [
                                  {
                                      text: format(t.chats.row.said, { name: from, text: "" }),
                                      plain: true,
                                  },
                              ]
                            : []),
                        ...parts.map((part) => ({
                            text: part.text,
                            ...(part.found && {
                                style: { fontWeight: "700" as const, color: colors.text },
                            }),
                        })),
                    ]}
                />
            </View>
        </Pressable>
    );
});
