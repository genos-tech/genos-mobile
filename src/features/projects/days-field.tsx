/** The days a project's members work: each day is on or off, and one always stays. */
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
}: {
    days: number[];
    disabled: boolean;
    onChange: (days: number[]) => void;
}) {
    const t = useMessages();
    const words = t.project.manage;
    const language = useLanguage();
    const large = useLargeText();
    const last = days.length === 1;
    const press = (day: number) => {
        const on = days.includes(day);
        // What stands below says why.
        if (on && last) return haptics.error();
        haptics.selection();
        onChange(WEEK.filter((one) => (one === day ? !on : days.includes(one))));
    };
    return (
        <View style={{ gap: spacing.xs }}>
            <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                {t.project.workingDays}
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
                            accessibilityHint={on && last ? words.oneDay : undefined}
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
            <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                {last ? words.oneDay : words.daysHint}
            </ThemedText>
        </View>
    );
}
