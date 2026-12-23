import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { View } from "react-native";

import { colors } from "@/theme";

import { ThemedText } from "./themed-text";

/** One quiet line about the state of a screen, such as being offline. */
export function Pill({ icon, text }: { icon: SymbolViewProps["name"]; text: string }) {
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
                backgroundColor: colors.fill,
            }}
        >
            <SymbolView name={icon} tintColor={colors.textSecondary} size={17} />
            <ThemedText
                variant="footnote"
                style={{ flexShrink: 1, fontWeight: "500", color: colors.text }}
            >
                {text}
            </ThemedText>
        </View>
    );
}
