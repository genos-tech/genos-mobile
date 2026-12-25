/** One bar of an outline, with the Genos light running across it. */
import { useState } from "react";
import { type ColorValue, StyleSheet, useColorScheme, View } from "react-native";
import Animated, { cubicBezier } from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { colors, radius as radii, sweepLight } from "@/theme";
import { startedAgo, SWEEP_MS, type Width } from "@shared/loading-shape";

export const EASE_IN_OUT = cubicBezier(0.45, 0, 0.55, 1);

/** Only moved, never laid out anew, and on the UI thread: the loading behind it pays nothing. */
const SWEEP = {
    from: { transform: [{ translateX: "-100%" as const }] },
    to: { transform: [{ translateX: "100%" as const }] },
};

export function Bone({
    width,
    height,
    radius = radii.full,
    color = colors.fill,
}: {
    width: Width;
    height: number;
    radius?: number;
    color?: ColorValue;
}) {
    const still = useReducedMotion();
    const scheme = useColorScheme() === "dark" ? "dark" : "light";
    const [delay] = useState(() => startedAgo(SWEEP_MS));
    return (
        <View
            style={{
                width,
                height,
                flexShrink: 1,
                borderRadius: radius,
                borderCurve: "continuous",
                backgroundColor: color,
                overflow: "hidden",
            }}
        >
            {still ? null : (
                <Animated.View
                    testID="light"
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            backgroundImage: `linear-gradient(100deg, transparent 30%, ${sweepLight[scheme]} 50%, transparent 70%)`,
                            animationName: SWEEP,
                            animationDuration: SWEEP_MS,
                            animationDelay: delay,
                            animationIterationCount: "infinite",
                            animationTimingFunction: EASE_IN_OUT,
                        },
                    ]}
                />
            )}
        </View>
    );
}
