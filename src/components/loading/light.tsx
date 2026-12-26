/** The Genos light, running across what is on its way. The place it runs in cuts it off. */
import { useState } from "react";
import { StyleSheet, useColorScheme } from "react-native";
import Animated, { cubicBezier } from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { sweepLight } from "@/theme";
import { startedAgo, SWEEP_MS } from "@shared/loading-shape";

export const EASE_IN_OUT = cubicBezier(0.45, 0, 0.55, 1);

/** Only moved, never laid out anew, and on the UI thread: the loading behind it pays nothing. */
const SWEEP = {
    from: { transform: [{ translateX: "-100%" as const }] },
    to: { transform: [{ translateX: "100%" as const }] },
};

export function Light() {
    const still = useReducedMotion();
    const scheme = useColorScheme() === "dark" ? "dark" : "light";
    const [delay] = useState(() => startedAgo(SWEEP_MS));
    if (still) return null;
    return (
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
    );
}
