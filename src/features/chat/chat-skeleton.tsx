import { View } from "react-native";

import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";

const LINES = [
    [120, "92%", "64%"],
    [88, "48%"],
    [140, "86%", "78%"],
    [96, "70%"],
] as const;

const bar = (width: number | `${number}%`, height: number) => ({
    width,
    height,
    borderRadius: radius.full,
    backgroundColor: colors.fill,
});

/** Messages without words, at the bottom, where the newest will be. */
export function ChatSkeleton() {
    const t = useMessages();
    return (
        <View
            accessible
            accessibilityLabel={t.loading}
            accessibilityState={{ busy: true }}
            style={{ flex: 1, justifyContent: "flex-end", gap: spacing.lg, padding: spacing.md }}
        >
            {LINES.map(([name, ...lines]) => (
                <View key={name} style={{ flexDirection: "row", gap: 10 }}>
                    <View style={bar(36, 36)} />
                    <View style={{ flex: 1, gap: 10, paddingTop: 4 }}>
                        <View style={bar(name, 11)} />
                        {lines.map((width) => (
                            <View key={width} style={bar(width, 12)} />
                        ))}
                    </View>
                </View>
            ))}
        </View>
    );
}
