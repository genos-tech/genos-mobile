import { SymbolView } from "expo-symbols";
import { memo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Peekable } from "@/features/peek/peekable";
import { type Peek, peekedPath, peekOf } from "@/features/peek/peek";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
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
    onPeek,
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
    onPeek: (key: string, peek: Peek, target: Target) => void;
}) {
    const t = useMessages();
    const large = useLargeText();
    const [pressed, setPressed] = useState(false);
    const { entry, read } = activity;
    const row = activityRow(entry, t.inbox.words, t.chats.row, names, userId);
    const time = entry.at ? times.short(entry.at, now) : "";
    const looked = peekOf(row.target, [spoken(row.sentence), row.text ?? ""]);
    const label = [read ? "" : t.inbox.unread, spoken(row.sentence), row.via, row.text, time];
    return (
        <View
            style={{
                flexDirection: "row",
                marginHorizontal: spacing.md,
                paddingStart: START,
                backgroundColor: pressed ? colors.fill : colors.surface,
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
            <View
                style={{
                    flex: 1,
                    flexDirection: large ? "column" : "row",
                    borderBottomWidth: 0,
                }}
            >
                <Peekable
                    peek={looked?.peek ?? null}
                    path={looked ? peekedPath(looked.path, entry.key) : ""}
                    fill={!large}
                >
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={label.filter(Boolean).join(". ")}
                        accessibilityActions={
                            looked ? [{ name: "peek", label: t.peek.action }] : undefined
                        }
                        onAccessibilityAction={({ nativeEvent }) => {
                            if (looked && nativeEvent.actionName === "peek") {
                                onPeek(entry.key, looked.peek, row.target!);
                            }
                        }}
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
                        <View style={{ flex: large ? undefined : 1, paddingBottom: GAP }}>
                            <SentenceText
                                variant="secondary"
                                sentence={row.sentence}
                                nameWeight={read ? "600" : "700"}
                                style={{ fontWeight: "500", color: colors.text }}
                            />
                            {row.via ? (
                                <ThemedText
                                    variant="footnote"
                                    style={{ color: colors.textTertiary }}
                                >
                                    {row.via}
                                </ThemedText>
                            ) : null}
                            {row.text ? (
                                <ThemedText
                                    variant="secondary"
                                    numberOfLines={large ? undefined : 2}
                                >
                                    {row.text}
                                </ThemedText>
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
                            // The check below has room around it, so that it ends here too.
                            marginEnd: large ? 0 : (MIN_TOUCH - CHECK) / 2,
                        }}
                    >
                        {time}
                    </ThemedText>
                    {read ? null : (
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${t.inbox.done}: ${spoken(row.sentence)}`}
                            onPress={() => onDone(entry.key)}
                            hitSlop={{ bottom: spacing.sm }}
                            style={(state) => ({
                                width: MIN_TOUCH,
                                height: large ? MIN_TOUCH : 36,
                                alignItems: "center",
                                justifyContent: "center",
                                opacity: state.pressed ? 0.5 : 1,
                            })}
                        >
                            <SymbolView
                                name="checkmark.circle"
                                tintColor={colors.textTertiary}
                                size={CHECK}
                            />
                        </Pressable>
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
    );
});
