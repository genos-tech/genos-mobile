import type { SymbolViewProps } from "expo-symbols";
import { View } from "react-native";

import { colors } from "@/theme";

import { LineSymbol } from "./line-symbol";
import { ThemedText } from "./themed-text";

/**
 * One quiet line about the state of a screen, such as being offline. Words and their symbol alone:
 * with a ground of its own it looked like a filter or a button.
 */
export function Pill({
    icon,
    text,
}: {
    icon: SymbolViewProps["name"];
    text: string;
    /** Kept for the screens with cards; a line without a ground looks the same on both. */
    grouped?: boolean;
}) {
    return (
        <View
            accessible
            accessibilityRole="text"
            accessibilityLiveRegion="polite"
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                minHeight: 34,
                paddingVertical: 6,
                paddingHorizontal: 2,
            }}
        >
            <LineSymbol name={icon} tintColor={colors.textSecondary} size={17} />
            <ThemedText
                variant="footnote"
                style={{ flexShrink: 1, fontWeight: "500", color: colors.textSecondary }}
            >
                {text}
            </ThemedText>
        </View>
    );
}
