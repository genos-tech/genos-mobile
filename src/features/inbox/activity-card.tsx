import { SymbolView } from "expo-symbols";
import { memo, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { MarkedText } from "@/components/marked-text";
import { Comes, useChanged } from "@/components/moves";
import { Press } from "@/components/press";
import { type RowAction, spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { useSpokenEmoji } from "@/features/emoji/emoji-text";
import { Peekable } from "@/features/peek/peekable";
import { type Peek, peekedPath, peekOf } from "@/features/peek/peek";
import { openPerson } from "@/features/people/open-person";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { colors, icons, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
import type { Activity } from "@shared/inbox";
import { activityRow, type ChatNames, spoken, type Target } from "@shared/inbox-row";

import { Picture } from "./picture";
import { SentenceText } from "./sentence-text";

const GAP = 12;
const START = 14;
const END_COLUMN = 56;
/** The check, in its place to touch, and what is left of the row after that. */
const CHECK = 23;
const END = 4;

/** One row of the activities. Drawn again only when it, the day or the language changes. */
export const ActivityCard = memo(function ActivityCard({
    activity,
    first,
    last,
    userId,
    names,
    times,
    now,
    onOpen,
    onDone,
    onUnread,
    onPeek,
    onRemind,
    testPress,
}: {
    activity: Activity;
    first: boolean;
    last: boolean;
    userId: string;
    names: ChatNames;
    times: Times;
    /** Any moment of the current day. */
    now: number;
    onOpen: (key: string, target: Target | null) => void;
    onDone: (key: string) => void;
    onUnread: (key: string) => void;
    onPeek: (key: string, peek: Peek, target: Target) => void;
    onRemind: (messageId: string) => void;
    testPress?: string;
}) {
    const t = useMessages();
    const large = useLargeText();
    const said = useSpokenEmoji();
    const [pressed, setPressed] = useState(false);
    const { entry, read } = activity;
    const row = activityRow(entry, t.inbox.words, t.chats.row, names, userId);
    const time = entry.at ? times.short(entry.at, now) : "";
    const looked = peekOf(row.target, [spoken(row.sentence), row.text ?? ""]);
    // Of a message in a chat only: the phone has no reminder of a task or a note yet.
    const messageId =
        entry.kind === "feed" && entry.surface === null && entry.chatId ? entry.message?.id : null;
    // Every row has this one, so that a held row never shows a menu with nothing in it.
    const leading: RowAction[] = [
        read
            ? {
                  key: "unread",
                  title: t.swipe.unread,
                  icon: "message.badge",
                  color: "accentText",
                  run: () => onUnread(entry.key),
              }
            : {
                  key: "done",
                  title: t.swipe.done,
                  icon: icons.done,
                  color: "ok",
                  run: () => onDone(entry.key),
              },
    ];
    const trailing: RowAction[] = messageId
        ? [
              {
                  key: "remind",
                  title: t.swipe.remind,
                  icon: "bell",
                  color: "warn",
                  run: () => onRemind(messageId),
              },
          ]
        : [];
    const who =
        typeof row.picture === "object" && "userId" in row.picture && row.picture.userId
            ? { id: row.picture.userId, name: row.picture.person }
            : null;
    const justDone = useChanged(read);
    // Only what a person wrote is read with its pictures' names.
    const words = row.plain ? row.text : row.text && said(row.text);
    const label = [read ? "" : t.inbox.unread, spoken(row.sentence), row.via, words, time];
    return (
        <View
            style={{
                marginHorizontal: spacing.md,
                borderCurve: "continuous",
                overflow: "hidden",
                ...(first && {
                    borderTopStartRadius: radius.rows,
                    borderTopEndRadius: radius.rows,
                }),
                ...(last && {
                    borderBottomStartRadius: radius.rows,
                    borderBottomEndRadius: radius.rows,
                }),
            }}
        >
            <Swipe leading={leading} trailing={trailing} testPress={testPress}>
                <View
                    style={{
                        paddingStart: START,
                        backgroundColor: pressed ? colors.fill : colors.surface,
                    }}
                >
                    <View style={{ flexDirection: large ? "column" : "row" }}>
                        <Peekable
                            peek={looked?.peek ?? null}
                            path={looked ? peekedPath(looked.path, entry.key) : ""}
                            fill={!large}
                            actions={[...leading, ...trailing]}
                        >
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={label.filter(Boolean).join(". ")}
                                {...spokenActions(
                                    ...(looked
                                        ? [
                                              {
                                                  key: "peek",
                                                  title: t.peek.action,
                                                  run: () =>
                                                      onPeek(entry.key, looked.peek, row.target!),
                                              },
                                          ]
                                        : []),
                                    ...leading,
                                    ...trailing,
                                    ...(who
                                        ? [
                                              {
                                                  key: "person",
                                                  title: t.person.title,
                                                  run: () => openPerson(who.id, who.name),
                                              },
                                          ]
                                        : [])
                                )}
                                disabled={!row.target && read}
                                onPressIn={() => setPressed(true)}
                                onPressOut={() => setPressed(false)}
                                onPress={() => onOpen(entry.key, row.target)}
                                style={{
                                    flex: large ? undefined : 1,
                                    flexDirection: large ? "column" : "row",
                                    gap: large ? spacing.sm : GAP,
                                    paddingTop: GAP,
                                }}
                            >
                                <Picture of={row.picture} />
                                <View
                                    style={{
                                        flex: large ? undefined : 1,
                                        paddingBottom: GAP,
                                        // Nothing stands beside the words then: they keep the
                                        // same room on both sides.
                                        paddingEnd: large ? START : 0,
                                    }}
                                >
                                    <SentenceText
                                        variant="secondary"
                                        sentence={row.sentence}
                                        nameWeight={read ? "600" : "700"}
                                        style={{ fontWeight: "500", color: colors.text }}
                                    />
                                    {row.text ? (
                                        <MarkedText
                                            marks={row.marks}
                                            variant="secondary"
                                            numberOfLines={large ? undefined : 2}
                                            text={
                                                row.plain
                                                    ? [{ text: row.text, plain: true }]
                                                    : row.text
                                            }
                                        />
                                    ) : null}
                                </View>
                            </Pressable>
                        </Peekable>
                        <View
                            style={{
                                flexDirection: large ? "row" : "column",
                                alignItems: large ? "center" : "flex-end",
                                justifyContent: large ? "space-between" : undefined,
                                minWidth: END_COLUMN,
                                paddingTop: large ? 0 : GAP,
                                paddingStart: large ? 0 : spacing.sm,
                                paddingEnd: large ? spacing.md : END,
                            }}
                        >
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: spacing.xs,
                                    // The check below has room around it, so that it ends here too.
                                    marginEnd: large ? 0 : (MIN_TOUCH - CHECK) / 2,
                                }}
                            >
                                {row.viaApp ? <ViaAppMark app={row.viaApp} spoken /> : null}
                                <ThemedText
                                    variant="footnote"
                                    // Said with the row.
                                    accessible={false}
                                    accessibilityElementsHidden
                                    importantForAccessibility="no"
                                    style={{
                                        color: read ? colors.textTertiary : colors.accentText,
                                        fontWeight: read ? "400" : "500",
                                        fontVariant: ["tabular-nums"],
                                    }}
                                >
                                    {time}
                                </ThemedText>
                            </View>
                            {read ? (
                                justDone && <DoneMark />
                            ) : (
                                <Press
                                    accessibilityRole="button"
                                    accessibilityLabel={`${t.inbox.done}: ${spoken(row.sentence)}`}
                                    onPress={() => {
                                        haptics.selection();
                                        onDone(entry.key);
                                    }}
                                    hitSlop={{ bottom: spacing.sm }}
                                    style={{
                                        width: MIN_TOUCH,
                                        height: large ? MIN_TOUCH : 36,
                                        alignItems: "center",
                                        justifyContent: "center",
                                    }}
                                >
                                    <SymbolView
                                        name={icons.done}
                                        tintColor={colors.textTertiary}
                                        size={CHECK}
                                    />
                                </Press>
                            )}
                        </View>
                        {last ? null : (
                            <View
                                style={{
                                    position: "absolute",
                                    bottom: 0,
                                    end: 0,
                                    start: large ? 0 : 40 + GAP,
                                    height: StyleSheet.hairlineWidth,
                                    backgroundColor: colors.separator,
                                }}
                            />
                        )}
                    </View>
                </View>
            </Swipe>
        </View>
    );
});

/** Where the check was, for a moment: the tap or the swipe did it. */
function DoneMark() {
    const [there, setThere] = useState(true);
    useEffect(() => {
        const timer = setTimeout(() => setThere(false), 700);
        return () => clearTimeout(timer);
    }, []);
    if (!there) return null;
    return (
        <Comes
            how="pop"
            on
            style={{
                width: MIN_TOUCH,
                height: 36,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <SymbolView name={icons.doneFilled} tintColor={colors.ok} size={CHECK} />
        </Comes>
    );
}
