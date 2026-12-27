/** Days of the week: each is on or off, and one always stays. */
import { Pressable, View } from "react-native";

import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useLanguage, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";

import { weekday } from "./weekdays";

const WEEK = [1, 2, 3, 4, 5, 6, 7];

export function DaysField({
    days,
    disabled,
    onChange,
    label,
    hint,
    oneDay,
}: {
    days: number[];
    disabled: boolean;
    onChange: (days: number[]) => void;
    /** Where the days are not a project's working days. */
    label?: string;
    hint?: string | null;
    oneDay?: string;
}) {
    const t = useMessages();
    const words = t.project.manage;
    const language = useLanguage();
    const large = useLargeText();
    const last = days.length === 1;
    const onlyOne = oneDay ?? words.oneDay;
    const under = last ? onlyOne : hint === undefined ? words.daysHint : hint;
    const press = (day: number) => {
        const on = days.includes(day);
        // What stands below says why.
        if (on && last) return haptics.error();
        haptics.selection();
        onChange(WEEK.filter((one) => (one === day ? !on : days.includes(one))));
    };
    return (
        <View style={{ gap: spacing.xs }}>
            <ThemedText variant="secondary" style={{ paddingHorizontal: ROW_START }}>
                {label ?? t.project.workingDays}
            </ThemedText>
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: large ? "wrap" : "nowrap",
                    gap: large ? spacing.sm : spacing.xs,
                }}
            >
                {WEEK.map((day) => {
                    const on = days.includes(day);
                    return (
                        <Pressable
                            key={day}
                            accessibilityRole="checkbox"
                            accessibilityLabel={weekday(day, language, "long")}
                            accessibilityHint={on && last ? onlyOne : undefined}
                            accessibilityState={{ checked: on, disabled }}
                            disabled={disabled}
                            onPress={() => press(day)}
                            style={({ pressed }) => ({
                                flex: large ? undefined : 1,
                                minHeight: MIN_TOUCH,
                                paddingHorizontal: large ? spacing.md : 0,
                                alignItems: "center",
                                justifyContent: "center",
                                borderRadius: radius.full,
                                backgroundColor: on ? colors.accent : colors.sheetFill,
                                opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
                            })}
                        >
                            <ThemedText
                                style={{
                                    color: on ? colors.onAccent : colors.text,
                                    fontWeight: on ? "600" : "400",
                                }}
                            >
                                {weekday(day, language, large ? "short" : "narrow")}
                            </ThemedText>
                        </Pressable>
                    );
                })}
            </View>
            {under ? (
                <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                    {under}
                </ThemedText>
            ) : null}
        </View>
    );
}
