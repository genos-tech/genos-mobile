import { type DimensionValue, View } from "react-native";

import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";

const NAMES = [150, 118, 196, 134, 92, 170, 126];

const bar = (width: DimensionValue, height: number) => ({
    width,
    height,
    borderRadius: radius.full,
    backgroundColor: colors.fill,
});

/** Rows without words, while the very first list is on its way. */
export function ListSkeleton() {
    const t = useMessages();
    return (
        <View accessible accessibilityLabel={t.loading} accessibilityState={{ busy: true }}>
            {NAMES.map((width, index) => (
                <View
                    key={width}
                    style={{
                        flexDirection: "row",
                        gap: 12,
                        height: 84,
                        paddingTop: 12,
                        paddingHorizontal: spacing.md,
                    }}
                >
                    <View style={bar(48, 48)} />
                    <View style={{ flex: 1, gap: 11, paddingTop: 5 }}>
                        <View style={bar(width, 13)} />
                        <View style={bar(index % 2 ? "72%" : "88%", 11)} />
                    </View>
                </View>
            ))}
        </View>
    );
}
