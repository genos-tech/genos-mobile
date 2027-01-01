import type { ReactNode } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { colors, useIconScale } from "@/theme";

/** A mark and the name next to it: an option that is not a chip of its own. */
export function Named({ mark, name, note }: { mark: ReactNode; name: string; note?: string }) {
    const scale = useIconScale();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {/* One width, so that the names stand in a line. */}
            <View style={{ width: 28 * scale, alignItems: "center" }}>{mark}</View>
            <View style={{ flexShrink: 1 }}>
                <ThemedText style={{ alignSelf: "flex-start" }}>{name}</ThemedText>
                {note ? (
                    <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                        {note}
                    </ThemedText>
                ) : null}
            </View>
        </View>
    );
}
