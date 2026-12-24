import { type DimensionValue, View } from "react-native";

import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";

import { CORNER } from "./activity-card";

const bar = (width: DimensionValue, height: number) => (
    <View style={{ width, height, borderRadius: radius.full, backgroundColor: colors.fill }} />
);

/** Cards and rows without words, while the very first inbox is on its way. */
export function InboxSkeleton() {
    const t = useMessages();
    const surface = {
        marginHorizontal: spacing.md,
        borderRadius: CORNER,
        borderCurve: "continuous",
        backgroundColor: colors.surface,
    } as const;
    return (
        <View accessible accessibilityLabel={t.loading} accessibilityState={{ busy: true }}>
            <View style={{ padding: spacing.md, paddingBottom: 6 }}>{bar(104, 17)}</View>
            {[0, 1].map((card) => (
                <View key={card} style={{ ...surface, marginBottom: 10, padding: 14 }}>
                    <View style={{ flexDirection: "row", gap: 12 }}>
                        {bar(40, 40)}
                        <View style={{ flex: 1, gap: 10, paddingTop: 4 }}>
                            {bar("92%", 13)}
                            {bar("58%", 11)}
                        </View>
                    </View>
                    <View
                        style={{ flexDirection: "row", gap: 8, marginTop: 12, paddingStart: 52 }}
                    >
                        {bar(92, 44)}
                        {bar(92, 44)}
                    </View>
                </View>
            ))}
            <View style={{ padding: spacing.md, paddingBottom: spacing.sm }}>{bar(112, 17)}</View>
            <View style={{ ...surface, paddingVertical: 6 }}>
                {[84, 70, 84, 70].map((width, index) => (
                    <View
                        key={index}
                        style={{ flexDirection: "row", gap: 12, height: 64, padding: 12 }}
                    >
                        {bar(40, 40)}
                        <View style={{ flex: 1, gap: 10, paddingTop: 4 }}>
                            {bar(`${width}%`, 12)}
                            {bar("56%", 11)}
                        </View>
                    </View>
                ))}
            </View>
        </View>
    );
}
