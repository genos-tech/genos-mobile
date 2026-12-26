import { View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { colors, spacing } from "@/theme";

/** What went wrong, under what was pressed. */
export function Problem({ text }: { text: string | null }) {
    if (!text) return null;
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: spacing.md,
            }}
        >
            <LineSymbol name="exclamationmark.circle.fill" tintColor={colors.danger} size={16} />
            <ThemedText
                variant="footnote"
                style={{ flexShrink: 1, fontWeight: "500", color: colors.danger }}
            >
                {text}
            </ThemedText>
        </View>
    );
}
