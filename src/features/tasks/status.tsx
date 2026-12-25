import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Pressable, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import type { Messages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { type ColorName, colors, MIN_TOUCH, radius } from "@/theme";
import { format } from "@shared/format";
import { dayOf, daysUntil, dueTone, urgency } from "@shared/task-list";
import type { Status, TaskRow } from "@shared/task-server";

/** The same meaning as on the web, always a symbol of its own next to the color. */
export const STATUS: Record<
    Status,
    { icon: SymbolViewProps["name"]; color: ColorName; ground: ColorName }
> = {
    Open: { icon: "circle", color: "info", ground: "infoSubtle" },
    WIP: { icon: "play.circle", color: "warn", ground: "warnSubtle" },
    Blocked: { icon: "nosign", color: "danger", ground: "dangerSubtle" },
    Pending: { icon: "pause.circle", color: "textSecondary", ground: "fill2" },
    Closed: { icon: "checkmark.circle", color: "ok", ground: "okSubtle" },
    Rejected: { icon: "minus.circle", color: "rejected", ground: "rejectedSubtle" },
    Deleted: { icon: "trash.circle", color: "textSecondary", ground: "fill2" },
};

export function StatusIcon({ status, size }: { status: Status; size: number }) {
    const { icon, color } = STATUS[status];
    return <SymbolView name={icon} tintColor={colors[color]} size={size} />;
}

/** The status in words, on its own color. */
export function StatusPill({
    status,
    name,
    size,
    said,
    onPress,
}: {
    status: Status;
    name: string;
    size: number;
    /** What a screen reader says. */
    said: string;
    onPress: () => void;
}) {
    const { icon, color, ground } = STATUS[status];
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={said}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                minHeight: MIN_TOUCH,
                paddingVertical: 8,
                paddingHorizontal: 14,
                borderRadius: radius.full,
                backgroundColor: colors[ground],
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <SymbolView name={icon} tintColor={colors[color]} size={size} />
            <ThemedText variant="headline" style={{ color: colors[color], flexShrink: 1 }}>
                {name}
            </ThemedText>
            <SymbolView
                name="chevron.down"
                weight="semibold"
                tintColor={colors[color]}
                size={size * 0.6}
            />
        </Pressable>
    );
}

const BAR = { width: 3, gap: 1, step: 3 };

/** Four bars, more of them for what is more urgent. Read out by the row they stand in. */
export function PriorityBars({ priority, scale = 1 }: { priority: string; scale?: number }) {
    const level = urgency(priority);
    if (level === 5) {
        return (
            <SymbolView
                name="exclamationmark.triangle.fill"
                tintColor={colors.danger}
                size={14 * scale}
            />
        );
    }
    const color = level === 4 ? colors.warn : level === 3 ? colors.info : colors.textSecondary;
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "flex-end",
                gap: BAR.gap * scale,
                height: BAR.step * 4 * scale,
            }}
        >
            {[1, 2, 3, 4].map((bar) => (
                <View
                    key={bar}
                    style={{
                        width: BAR.width * scale,
                        height: bar * BAR.step * scale,
                        borderRadius: 0.75 * scale,
                        backgroundColor: color,
                        opacity: bar <= level ? 1 : 0.28,
                    }}
                />
            ))}
        </View>
    );
}

export function priorityName(priority: string, t: Messages): string {
    const names: Record<string, string> = t.tasks.priorities;
    return names[priority.toLowerCase()] ?? priority;
}

const DUE_COLOR = { late: "danger", today: "warn", plain: "textSecondary" } as const;

/** "2 days late", "Yesterday", "Today", "Fri" or a date, and its color. */
export function dueText(row: TaskRow, today: number, times: Times, t: Messages) {
    if (!row.due) return null;
    const tone = dueTone(row, today);
    const days = daysUntil(row.due, today);
    const text =
        tone === "late" && days < -1
            ? format(t.tasks.daysLate, { count: -days })
            : days === -1
              ? t.time.yesterday
              : times.coming(dayOf(row.due), today);
    return { text, color: colors[DUE_COLOR[tone]] };
}
