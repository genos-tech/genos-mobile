import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { CardRow, type Place } from "@/components/rows";
import { spokenActions, Swipe } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { openPeek } from "@/features/peek/peek";
import { Peekable } from "@/features/peek/peekable";
import { useLanguage, useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, useIconScale } from "@/theme";
import { format } from "@shared/format";
import type { TaskRow } from "@shared/task-server";

import { taskRuleWords } from "./repeat-words";
import { dueText, PriorityBars, priorityName, StatusIcon } from "./status";
import { isFinished, taskSwipe, useTaskAct } from "./use-task-swipe";

const ICON = 24;
/** How far the circle's place to tap reaches to each side. */
const REACH = 10;
const GAP = 12;

/** One task in a list. Drawn again only when it, the day or the language changes. */
export const TaskLine = memo(function TaskLine({
    row,
    status,
    detail,
    tint,
    personId,
    under = 0,
    first,
    last,
    today,
    times,
    onOpen,
    testPress,
}: Place & {
    row: TaskRow;
    /** The project's own name of its status, for a screen reader. */
    status: string;
    /** What this list does not say already: the project, or who does it. */
    detail?: string;
    /** The project's own color of its status. */
    tint?: string;
    /** Set when `detail` is a person: their picture stands before the name. */
    personId?: string;
    /** How many open tasks hang under it. */
    under?: number;
    today: number;
    times: Times;
    onOpen: (id: string) => void;
    testPress?: string;
}) {
    const t = useMessages();
    const scale = useIconScale();
    const spokenOf = useSpokenEmoji();
    const router = useRouter();
    const act = useTaskAct();
    const peek = () =>
        openPeek(router, { peek: { kind: "task", id: row.id }, open: () => onOpen(row.id) });
    const { said } = t.tasks;
    const due = dueText(row, today, times, t);
    const below = under ? format(said.under, { count: under }) : "";
    const language = useLanguage();
    const { repeat } = row;
    const rule = repeat
        ? [
              t.taskRepeat.name,
              taskRuleWords(t, language, repeat),
              repeat.paused ? t.taskRepeat.paused : "",
          ]
        : [];
    const label = [
        row.title,
        status,
        row.isMilestone ? t.tasks.milestone : "",
        row.displayId,
        due ? format(said.due, { day: due.text }) : "",
        row.priority ? format(said.priority, { name: priorityName(row.priority, t) }) : "",
        detail,
        below,
        ...rule,
    ];
    const finished = isFinished(row);
    const { leading, trailing } = taskSwipe(t, row, (what) => act(row, what));
    return (
        <CardRow
            first={first}
            last={last}
            indent={ICON * scale + GAP}
            label={spokenOf(label.filter(Boolean).join(". "))}
            onPress={() => onOpen(row.id)}
            around={(line) => (
                <Swipe leading={leading} trailing={trailing} testPress={testPress}>
                    <Peekable
                        peek={{ kind: "task", id: row.id }}
                        path={`/task/${row.id}`}
                        actions={[...leading, ...trailing]}
                    >
                        {line}
                    </Peekable>
                </Swipe>
            )}
            spoken={spokenActions(
                { key: "peek", title: t.peek.action, run: peek },
                ...leading,
                ...trailing
            )}
            style={{ flexDirection: "row", gap: GAP, paddingVertical: 11 }}
        >
            {row.isMilestone ? (
                // Not a milestone: that would finish everything under it with one tap.
                <View style={{ width: ICON * scale, alignItems: "center" }}>
                    <StatusIcon status={row.status} size={ICON * scale} tint={tint} />
                </View>
            ) : (
                // The circle finishes the task, as a to-do's does. A screen reader has the same
                // as an action of the row.
                <Pressable
                    accessible={false}
                    testID={`circle-${row.id}`}
                    onPress={() => act(row, finished ? "reopen" : "close")}
                    style={({ pressed }) => ({
                        width: ICON * scale + 2 * REACH,
                        marginHorizontal: -REACH,
                        marginVertical: -11,
                        paddingTop: 11,
                        minHeight: MIN_TOUCH,
                        alignItems: "center",
                        opacity: pressed ? 0.4 : 1,
                    })}
                >
                    <StatusIcon status={row.status} size={ICON * scale} tint={tint} />
                </Pressable>
            )}
            <View style={{ flex: 1, gap: 4 }}>
                <EmojiText
                    style={{
                        fontWeight: "500",
                        color: finished ? colors.textSecondary : colors.text,
                    }}
                    text={row.title}
                />
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        alignItems: "center",
                        columnGap: 10,
                        rowGap: 2,
                    }}
                >
                    <Meta text={row.displayId} />
                    {due ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <SymbolView name="calendar" tintColor={due.color} size={14 * scale} />
                            <Meta text={due.text} color={due.color} />
                        </View>
                    ) : null}
                    {repeat ? (
                        <SymbolView
                            // Dimmed while paused, as on the web: a pause sign reads as a status.
                            name="repeat"
                            tintColor={repeat.paused ? colors.textTertiary : colors.accentText}
                            size={14 * scale}
                        />
                    ) : null}
                    {row.priority ? <PriorityBars priority={row.priority} scale={scale} /> : null}
                    {row.isMilestone ? (
                        <SymbolView
                            name="flag"
                            tintColor={colors.textSecondary}
                            size={14 * scale}
                        />
                    ) : null}
                    {below ? <Meta text={below} /> : null}
                    {detail && personId ? (
                        <View
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 4,
                                flexShrink: 1,
                            }}
                        >
                            <Avatar name={detail} size={16 * scale} userId={personId} />
                            <Meta text={detail} />
                        </View>
                    ) : detail ? (
                        <Meta text={detail} />
                    ) : null}
                </View>
            </View>
        </CardRow>
    );
});

function Meta({
    text,
    color = colors.textSecondary,
}: {
    text: string;
    color?: typeof colors.text;
}) {
    return (
        <ThemedText
            variant="footnote"
            numberOfLines={1}
            style={{ color, flexShrink: 1, fontVariant: ["tabular-nums"] }}
        >
            {text}
        </ThemedText>
    );
}
