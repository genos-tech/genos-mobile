import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { View } from "react-native";

import { Avatar } from "@/components/avatar";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, useIconScale } from "@/theme";
import { format } from "@shared/format";
import type { TaskRow } from "@shared/task-server";

import { dueText, PriorityBars, priorityName, StatusIcon } from "./status";

const ICON = 24;
const GAP = 12;

/** One task in a list. Drawn again only when it, the day or the language changes. */
export const TaskLine = memo(function TaskLine({
    row,
    status,
    detail,
    personId,
    under = 0,
    first,
    last,
    today,
    times,
    onOpen,
}: Place & {
    row: TaskRow;
    /** The project's own name of its status, for a screen reader. */
    status: string;
    /** What this list does not say already: the project, or who does it. */
    detail?: string;
    /** Set when `detail` is a person: their picture stands before the name. */
    personId?: string;
    /** How many open tasks hang under it. */
    under?: number;
    today: number;
    times: Times;
    onOpen: (id: string) => void;
}) {
    const t = useMessages();
    const scale = useIconScale();
    const { said } = t.tasks;
    const due = dueText(row, today, times, t);
    const below = under ? format(said.under, { count: under }) : "";
    const label = [
        row.title,
        status,
        row.isMilestone ? t.tasks.milestone : "",
        row.displayId,
        due ? format(said.due, { day: due.text }) : "",
        row.priority ? format(said.priority, { name: priorityName(row.priority, t) }) : "",
        detail,
        below,
    ];
    const finished = row.status === "Closed" || row.status === "Rejected";
    return (
        <CardRow
            first={first}
            last={last}
            indent={ICON * scale + GAP}
            label={label.filter(Boolean).join(". ")}
            onPress={() => onOpen(row.id)}
            style={{ flexDirection: "row", gap: GAP, paddingVertical: 11 }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>
                <StatusIcon status={row.status} size={ICON * scale} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
                <ThemedText
                    style={{
                        fontWeight: "500",
                        color: finished ? colors.textSecondary : colors.text,
                    }}
                >
                    {row.title}
                </ThemedText>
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
