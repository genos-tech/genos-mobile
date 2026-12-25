import { View } from "react-native";

import { Bone } from "@/components/loading/bone";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";

const LINES = [
    [120, "92%", "64%"],
    [88, "48%"],
    [140, "86%", "78%"],
    [96, "70%"],
] as const;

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
                    <Bone width={36} height={36} />
                    <View style={{ flex: 1, gap: 10, paddingTop: 4 }}>
                        <Bone width={name} height={11} />
                        {lines.map((width) => (
                            <Bone key={width} width={width} height={12} />
                        ))}
                    </View>
                </View>
            ))}
            <BreathingMark />
        </View>
    );
}
