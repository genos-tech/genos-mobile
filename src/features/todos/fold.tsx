import { SymbolView } from "expo-symbols";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useReducedMotion } from "@/platform/reduced-motion";
import { colors, EASE_OUT, MIN_TOUCH, motion, spacing, useIconScale } from "@/theme";

/** A heading that shows or hides what is under it. */
export function Fold({
    text,
    count,
    open,
    onPress,
}: {
    text: string;
    count: number;
    open: boolean;
    onPress: () => void;
}) {
    const scale = useIconScale();
    const still = useReducedMotion();
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={`${text}, ${count}`}
            accessibilityState={{ expanded: open }}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                minHeight: MIN_TOUCH,
                marginTop: spacing.xs,
                paddingHorizontal: spacing.md,
            }}
        >
            <ThemedText variant="title3" style={{ flexShrink: 1 }}>
                {text}
            </ThemedText>
            <ThemedText
                style={{
                    color: colors.textTertiary,
                    fontWeight: "500",
                    fontVariant: ["tabular-nums"],
                }}
            >
                {count}
            </ThemedText>
            <View style={{ flexGrow: 1 }} />
            <Animated.View
                style={{
                    transform: [{ rotate: open ? "180deg" : "0deg" }],
                    transitionProperty: "transform",
                    transitionDuration: still ? 0 : motion.change,
                    transitionTimingFunction: EASE_OUT,
                }}
            >
                <SymbolView
                    name="chevron.down"
                    weight="semibold"
                    tintColor={colors.textTertiary}
                    size={14 * scale}
                />
            </Animated.View>
        </Press>
    );
}
