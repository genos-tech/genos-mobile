import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { I18nManager, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { MarkedText } from "@/components/marked-text";
import { MEDIA_ICON } from "@/components/media-icon";
import { type RowAction, spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { Peekable } from "@/features/peek/peekable";
import { openPerson } from "@/features/people/open-person";
import { chatPicture } from "@/features/pictures/use-picture";
import { useSafetyState } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, icons, radius, spacing, useLargeText } from "@/theme";
import type { AppDraft } from "@shared/app-drafts";
import { chatRow, kindName, quieted } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import { blockedPreview } from "@shared/folding";
import { format } from "@shared/format";
import { VIA_APP_NAMES } from "@shared/via-app";

import { type ChatAct, chatSwipe } from "./use-chat-swipe";

const NOBODY: ReadonlySet<string> = new Set();
const AVATAR = 48;
const LARGE_AVATAR = 64;
const GAP = 12;
const MARK = 14;

/** Drawn again only when its own chat, the day or the language changes. */
export const ChatListRow = memo(function ChatListRow({
    chat,
    draft,
    appDraft,
    userId,
    times,
    now,
    pinned = false,
    muted = false,
    online = false,
    huddle = 0,
    onOpen,
    onPeek,
    onAct,
    testPress,
}: {
    chat: Chat;
    draft: string | undefined;
    /** What an AI app wrote for the person to send in it. */
    appDraft?: AppDraft;
    userId: string;
    times: Times;
    /** Any moment of the current day. */
    now: number;
    pinned?: boolean;
    muted?: boolean;
    /** The person of a direct chat is online. */
    online?: boolean;
    /** How many people are in its huddle now. */
    huddle?: number;
    onOpen: (chatId: string) => void;
    onPeek: (chatId: string) => void;
    /** What the swipe and the menu of the held row do. */
    onAct: (chat: Chat, act: ChatAct, name: string) => void;
    testPress?: string;
}) {
    const t = useMessages();
    const large = useLargeText();
    const said = useSpokenEmoji();
    // The marks grow with the words beside them.
    const mark = MARK * Math.max(1, useWindowDimensions().fontScale);
    // The last words of a person who was blocked are not shown: only that they wrote.
    const safety = useSafetyState();
    const calm = quieted(chat, safety?.ids ?? NOBODY);
    // A blocked person's own chat says only that, and shows nothing as new.
    const shut = calm !== chat;
    const plain = chatRow(calm, userId, t.chats.row, shut ? undefined : draft, appDraft);
    const blocked =
        !plain.draft && safety ? blockedPreview(chat.latestMessage, safety, chat.kind) : null;
    const unshown = blocked || shut;
    const row = unshown
        ? {
              ...plain,
              from: null,
              text: blocked
                  ? format(t.safety.fold.preview, { name: blocked.name })
                  : t.chats.row.blocked,
              marks: undefined,
              media: null,
              ...(shut && { mentioned: false, viaApp: undefined, draftWaiting: false }),
          }
        : plain;
    const unread = row.unread !== null || row.marked;
    const time = row.at === null ? "" : times.short(row.at, now);
    // The name is plain text: only what was written shows pictures. Right to left, before a
    // picture's words the name would set the direction of the line: the mark keeps it the
    // app's, and the name is set apart.
    const apart = I18nManager.isRTL && !!row.media;
    const name = apart ? `\u2068${row.from}\u2069` : row.from;
    const from = row.from
        ? (apart ? "\u200F" : "") + format(t.chats.row.said, { name: name ?? "", text: "" })
        : "";
    const line = from ? [{ text: from, plain: true }, { text: row.text }] : row.text;

    // Offered by a server that keeps the mark, for a chat with something in it.
    const canUnread = calm.markedUnread !== undefined && chat.latestMessage !== null;
    const { leading, trailing } = chatSwipe(t, { unread, canUnread, muted, pinned }, (act) =>
        onAct(chat, act, row.name)
    );

    const picture = chatPicture(chat);
    // The row opens the chat, wherever it is tapped. Held, it also leads to who or what it is.
    const about: RowAction = picture.userId
        ? {
              key: "about",
              title: t.person.title,
              icon: "person.crop.circle",
              color: "textSecondary",
              run: () => openPerson(picture.userId!, row.name),
          }
        : {
              key: "about",
              title: t.chatPage.about,
              icon: "info.circle",
              color: "textSecondary",
              run: () => router.push(`/chat/${chat.id}/profile`),
          };

    const kind = kindName(chat.kind);
    const spoken = [
        row.name,
        t.chats.row.kinds[kind],
        pinned && t.chats.row.pinned,
        muted && t.chats.row.muted,
        online && t.chats.row.online,
        huddle > 0 && format(t.huddle.live, { count: huddle }),
        row.unread && format(t.chats.row.unread, { count: row.unread }),
        row.marked && t.chats.row.marked,
        row.mentioned && t.chats.row.mentioned,
        row.viaApp &&
            format(row.draft ? t.chat.appDraft.from : t.inbox.words.said.via, {
                app: VIA_APP_NAMES[row.viaApp],
            }),
        row.draftWaiting && t.chats.row.draft,
        row.text && from + said(row.text),
        time,
    ];
    return (
        <Swipe leading={leading} trailing={trailing} testPress={testPress}>
            <Peekable
                peek={{ kind: "chat", id: chat.id }}
                path={`/chat/${chat.id}`}
                actions={[...leading, ...trailing, about]}
            >
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={spoken.filter(Boolean).join(". ")}
                    {...spokenActions(
                        { key: "peek", title: t.peek.action, run: () => onPeek(chat.id) },
                        ...leading,
                        ...trailing,
                        about
                    )}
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
                        <Avatar
                            name={row.name}
                            kind={row.kind}
                            size={large ? LARGE_AVATAR : AVATAR}
                            online={online}
                            mark={kind === "direct" ? undefined : kind}
                            {...picture}
                        />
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
                                alignItems: large ? "flex-start" : "center",
                                gap: large ? 0 : spacing.sm,
                            }}
                        >
                            {/* The muted mark stays right after the name, also a long one. */}
                            <View
                                style={{
                                    flex: large ? undefined : 1,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: spacing.xs,
                                }}
                            >
                                <ThemedText
                                    numberOfLines={large ? undefined : 1}
                                    style={{ flexShrink: 1, fontWeight: unread ? "700" : "500" }}
                                >
                                    {row.name}
                                </ThemedText>
                                {muted ? (
                                    <SymbolView
                                        testID="mark-muted"
                                        name="speaker.slash.fill"
                                        tintColor={colors.textTertiary}
                                        size={mark}
                                    />
                                ) : null}
                            </View>
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: spacing.xs,
                                }}
                            >
                                {row.draftWaiting ? (
                                    <ThemedText
                                        testID="mark-draft"
                                        variant="footnote"
                                        style={{ color: colors.warn, fontWeight: "600" }}
                                    >
                                        {t.chats.row.draft}
                                    </ThemedText>
                                ) : null}
                                {huddle ? <HuddleMark count={huddle} size={mark} /> : null}
                                {pinned ? (
                                    <SymbolView
                                        testID="mark-pinned"
                                        name="pin.fill"
                                        tintColor={colors.textTertiary}
                                        size={mark}
                                    />
                                ) : null}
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
                        </View>
                        <View
                            style={{
                                flexDirection: large ? "column" : "row",
                                alignItems: "flex-start",
                                gap: large ? spacing.xs : GAP,
                            }}
                        >
                            <View
                                style={{
                                    // Under each other, the mark still stands before its words.
                                    alignSelf: large ? "stretch" : undefined,
                                    flex: large ? undefined : 1,
                                    flexDirection: "row",
                                    alignItems: "flex-start",
                                    gap: spacing.xs,
                                }}
                            >
                                {row.viaApp ? (
                                    <View style={{ marginTop: 2 }}>
                                        <ViaAppMark app={row.viaApp} spoken />
                                    </View>
                                ) : null}
                                {row.media || (row.draft && !row.viaApp) ? (
                                    <LineSymbol
                                        name={row.media ? MEDIA_ICON[row.media] : "pencil"}
                                        tintColor={colors.textSecondary}
                                        size={17}
                                        style={{ marginTop: 2 }}
                                    />
                                ) : null}
                                <MarkedText
                                    marks={row.marks}
                                    variant="secondary"
                                    numberOfLines={2}
                                    style={{
                                        flex: 1,
                                        color: unread ? colors.text : colors.textSecondary,
                                    }}
                                    text={line}
                                />
                            </View>
                            {row.marked ? (
                                <Dot />
                            ) : unread ? (
                                <Badge label={row.unread ?? ""} mentioned={row.mentioned} />
                            ) : null}
                        </View>
                    </View>
                </Pressable>
            </Peekable>
        </Swipe>
    );
});

/** People talk in it now. */
function HuddleMark({ count, size }: { count: number; size: number }) {
    return (
        <View
            testID="mark-huddle"
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                paddingVertical: 1,
                paddingHorizontal: 7,
                borderRadius: radius.full,
                backgroundColor: colors.accentSubtle,
            }}
        >
            <SymbolView name={icons.huddle} tintColor={colors.accentText} size={size} />
            <ThemedText
                variant="footnote"
                style={{
                    color: colors.accentText,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                }}
            >
                {count}
            </ThemedText>
        </View>
    );
}

/** The badge of a chat marked unread by hand: the same circle, with nothing to count. */
function Dot() {
    const size = 12 * Math.max(1, useWindowDimensions().fontScale);
    return (
        <View
            testID="mark-unread"
            style={{
                width: size,
                height: size,
                marginTop: 4,
                borderRadius: radius.full,
                backgroundColor: colors.accent,
            }}
        />
    );
}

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
