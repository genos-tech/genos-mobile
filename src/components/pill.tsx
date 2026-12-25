import type { SymbolViewProps } from "expo-symbols";
import { View } from "react-native";

import { colors } from "@/theme";

import { LineSymbol } from "./line-symbol";
import { ThemedText } from "./themed-text";

/** One quiet line about the state of a screen, such as being offline. */
export function Pill({
    icon,
    text,
    grouped,
}: {
    icon: SymbolViewProps["name"];
    text: string;
    /** On the darker ground of a screen with cards. */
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
                paddingHorizontal: 14,
                borderRadius: 17,
                borderCurve: "continuous",
                backgroundColor: grouped ? colors.fill2 : colors.fill,
            }}
        >
            <LineSymbol name={icon} tintColor={colors.textSecondary} size={17} />
            <ThemedText
                variant="footnote"
                style={{ flexShrink: 1, fontWeight: "500", color: colors.text }}
            >
                {text}
            </ThemedText>
        </View>
    );
}
