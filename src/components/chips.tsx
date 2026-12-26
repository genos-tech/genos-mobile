import { ScrollView } from "react-native";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

const HEIGHT = 34;

/** What a list shows, one of a few, in a line that scrolls sideways when it must. */
export function Chips<T extends string>({
    options,
    value,
    onChange,
}: {
    options: { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
}) {
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.md }}
        >
            {options.map((option) => {
                const selected = option.value === value;
                return (
                    <Press
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => onChange(option.value)}
                        // The chip is lower than a comfortable target; what is tapped is not.
                        style={{ minHeight: MIN_TOUCH, justifyContent: "center" }}
                    >
                        <ThemedText
                            variant="secondary"
                            style={{
                                minHeight: HEIGHT,
                                paddingVertical: 7,
                                paddingHorizontal: 14,
                                borderRadius: radius.full,
                                overflow: "hidden",
                                fontWeight: "500",
                                backgroundColor: selected ? colors.accentSubtle : colors.fill,
                                color: selected ? colors.accentText : colors.text,
                            }}
                        >
                            {option.label}
                        </ThemedText>
                    </Press>
                );
            })}
        </ScrollView>
    );
}
