import { View } from "react-native";

import { colors, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

/** Names a part of a screen, with how many there are when that says something. */
export function Heading({
    text,
    count,
}: {
    text: string;
    /** 0 is not shown. */
    count: number | string;
}) {
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={count ? `${text}, ${count}` : text}
            style={{
                flexDirection: "row",
                alignItems: "baseline",
                gap: 7,
                paddingTop: 14,
                paddingHorizontal: spacing.md,
                paddingBottom: spacing.sm,
            }}
        >
            <ThemedText variant="title3">{text}</ThemedText>
            {count ? (
                <ThemedText
                    style={{
                        color: colors.textTertiary,
                        fontWeight: "500",
                        fontVariant: ["tabular-nums"],
                    }}
                >
                    {count}
                </ThemedText>
            ) : null}
        </View>
    );
}
