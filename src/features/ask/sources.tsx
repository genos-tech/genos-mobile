import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { openTarget } from "@/features/links/open-target";
import { type Messages, useMessages } from "@/i18n";
import { colors, icons, MIN_TOUCH, radius, spacing, useIconScale, useLargeText } from "@/theme";
import { type AskSource, sourceKey, sourceTarget } from "@shared/ask-sources";
import { format } from "@shared/format";

/** More are behind "Show all": an answer can name many. */
const FIRST = 3;
const ICON = 20;
const START = 14;
const BETWEEN = 12;

const ICONS: Record<string, SymbolViewProps["name"]> = {
    task: icons.task,
    milestone: "flag",
    project: icons.task,
    chat: "bubble.left.and.bubble.right",
    note: "note.text",
    todo: "checklist",
    calendar_event: "calendar",
};

function kindOf(source: AskSource, t: Messages["ask"]["source"]): string {
    switch (source.entity_type) {
        case "task":
            return source.task_display_id
                ? format(t.task, { id: source.task_display_id })
                : t.taskPlain;
        case "milestone":
            return t.milestone;
        case "project":
            return t.project;
        case "chat":
            if (source.thread_id) return t.thread;
            if (source.chat_type === "dm") return t.direct;
            return source.chat_type === "pm" ? t.projectChat : t.group;
        case "note":
            return t.note;
        case "todo":
            return t.todo;
        case "calendar_event":
            return t.event;
        default:
            return "";
    }
}

/** What a source is called. One without a name says what it is instead. */
export const sourceName = (source: AskSource, t: Messages["ask"]["source"]): string =>
    source.title?.trim() || kindOf(source, t) || t.untitled;

/** What an answer is based on. Each row opens it here in the app, or on the web without a screen. */
export function Sources({ sources }: { sources: AskSource[] }) {
    const t = useMessages().ask;
    const said = useSpokenEmoji();
    const large = useLargeText();
    const scale = useIconScale();
    const [all, setAll] = useState(false);
    if (!sources.length) return null;
    // A button that only shows one more row takes as much room as that row.
    const shown = all || sources.length <= FIRST + 1 ? sources : sources.slice(0, FIRST);
    const more = shown.length < sources.length;
    return (
        <View style={{ gap: spacing.sm }}>
            <ThemedText
                variant="footnote"
                accessibilityRole="header"
                style={{ fontWeight: "600" }}
            >
                {t.sources}
            </ThemedText>
            <View
                style={{
                    borderRadius: radius.rows,
                    borderCurve: "continuous",
                    overflow: "hidden",
                    backgroundColor: colors.fill,
                }}
            >
                {shown.map((source, index) => {
                    const target = sourceTarget(source);
                    const name = sourceName(source, t.source);
                    const kind = kindOf(source, t.source);
                    return (
                        <Pressable
                            key={sourceKey(source)}
                            accessible
                            accessibilityRole={target ? "button" : "text"}
                            accessibilityLabel={said(
                                kind && kind !== name ? `${name}, ${kind}` : name
                            )}
                            disabled={!target}
                            onPress={() => target && openTarget(target)}
                            style={({ pressed }) => ({
                                flexDirection: "row",
                                alignItems: "center",
                                gap: BETWEEN,
                                paddingStart: START,
                                backgroundColor: pressed ? colors.fill2 : undefined,
                            })}
                        >
                            <SymbolView
                                name={ICONS[source.entity_type] ?? "doc.text"}
                                tintColor={colors.textSecondary}
                                size={ICON * scale}
                            />
                            <View
                                style={[
                                    {
                                        flex: 1,
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: spacing.sm,
                                        minHeight: 52,
                                        paddingVertical: spacing.sm,
                                        paddingEnd: BETWEEN,
                                    },
                                    (index < shown.length - 1 || more) && line,
                                ]}
                            >
                                <View style={{ flex: 1 }}>
                                    <EmojiText
                                        variant="secondary"
                                        numberOfLines={large ? undefined : 1}
                                        style={{ color: colors.text, fontWeight: "500" }}
                                        text={name}
                                    />
                                    {kind && kind !== name ? (
                                        <ThemedText variant="footnote">{kind}</ThemedText>
                                    ) : null}
                                </View>
                                {target ? (
                                    <SymbolView
                                        name="chevron.forward"
                                        tintColor={colors.textTertiary}
                                        size={13}
                                    />
                                ) : null}
                            </View>
                        </Pressable>
                    );
                })}
                {more ? (
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => setAll(true)}
                        style={({ pressed }) => ({
                            minHeight: MIN_TOUCH,
                            justifyContent: "center",
                            paddingVertical: spacing.sm,
                            paddingStart: START + ICON * scale + BETWEEN,
                            paddingEnd: BETWEEN,
                            backgroundColor: pressed ? colors.fill2 : undefined,
                        })}
                    >
                        <ThemedText
                            variant="secondary"
                            style={{ color: colors.accentText, fontWeight: "500" }}
                        >
                            {format(t.allSources, { count: sources.length })}
                        </ThemedText>
                    </Pressable>
                ) : null}
            </View>
        </View>
    );
}

const line = {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
} as const;
