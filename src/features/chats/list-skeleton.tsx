import { View } from "react-native";

import { Bone } from "@/components/loading/bone";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";

const NAMES = [150, 118, 196, 134, 92, 170, 126];
/** With the mark under them, so many that it is still on the screen of a small phone. */
const ROWS_OF_A_SCREEN = 5;

/** Rows without words, while the very first list is on its way. */
export function ListSkeleton({ screen = false }: { screen?: boolean }) {
    const t = useMessages();
    return (
        <View accessible accessibilityLabel={t.loading} accessibilityState={{ busy: true }}>
            {NAMES.slice(0, screen ? ROWS_OF_A_SCREEN : NAMES.length).map((width, index) => (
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
                    <Bone width={48} height={48} />
                    <View style={{ flex: 1, gap: 11, paddingTop: 5 }}>
                        <Bone width={width} height={13} />
                        <Bone width={index % 2 ? "72%" : "88%"} height={11} />
                    </View>
                </View>
            ))}
            {screen ? <BreathingMark style={{ marginTop: spacing.md }} /> : null}
        </View>
    );
}
