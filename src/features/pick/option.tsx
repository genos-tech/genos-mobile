import type { ReactNode } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useIconScale } from "@/theme";

/** A mark and the name next to it: an option that is not a chip of its own. */
export function Named({ mark, name }: { mark: ReactNode; name: string }) {
    const scale = useIconScale();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {/* One width, so that the names stand in a line. */}
            <View style={{ width: 28 * scale, alignItems: "center" }}>{mark}</View>
            <ThemedText style={{ flexShrink: 1 }}>{name}</ThemedText>
        </View>
    );
}
