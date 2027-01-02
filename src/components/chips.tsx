/** A row of choices above a list, of which one is taken. */
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

import { Press } from "./press";
import { ThemedText } from "./themed-text";

const HEIGHT = 34;

export function Chips<T extends string>({
    value,
    options,
    onChange,
    children,
}: {
    value: T;
    options: { value: T; label: string }[];
    onChange: (value: T) => void;
    /** After the chips, such as another filter. The row then wraps, so nothing scrolls away. */
    children?: ReactNode;
}) {
    const line = { gap: spacing.sm, paddingHorizontal: spacing.md };
    const chips = (
        <>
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
            {children}
        </>
    );
    if (children) {
        return (
            <View style={[line, { flexDirection: "row", flexWrap: "wrap", alignItems: "center" }]}>
                {chips}
            </View>
        );
    }
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            // A tap chooses also while the keyboard is up, and leaves it there.
            keyboardShouldPersistTaps="always"
            contentContainerStyle={line}
        >
            {chips}
        </ScrollView>
    );
}
