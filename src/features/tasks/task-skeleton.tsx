import { View } from "react-native";

import { Bone } from "@/components/loading/bone";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";
import type { Width } from "@shared/loading-shape";

const bar = (width: Width, height: number) => <Bone width={width} height={height} />;

/**
 * Rows without words, while there is nothing on the device yet. With `screen` the whole screen
 * waits, and the mark breathes under them.
 */
export function TaskSkeleton({ rows = 6, screen = false }: { rows?: number; screen?: boolean }) {
    const t = useMessages();
    return (
        <View accessible accessibilityLabel={t.loading} accessibilityState={{ busy: true }}>
            <View style={{ padding: spacing.md, paddingBottom: spacing.sm }}>{bar(96, 17)}</View>
            <View
                style={{
                    marginHorizontal: spacing.md,
                    paddingVertical: 6,
                    borderRadius: radius.rows,
                    borderCurve: "continuous",
                    backgroundColor: colors.surface,
                }}
            >
                {Array.from({ length: rows }, (_, index) => (
                    <View
                        key={index}
                        style={{ flexDirection: "row", gap: 12, height: 62, padding: 14 }}
                    >
                        {bar(24, 24)}
                        <View style={{ flex: 1, gap: 10, paddingTop: 3 }}>
                            {bar(index % 2 ? "64%" : "86%", 12)}
                            {bar("44%", 10)}
                        </View>
                    </View>
                ))}
            </View>
            {screen ? <BreathingMark style={{ marginTop: spacing.lg }} /> : null}
        </View>
    );
}
