/** The small Genos mark that breathes while a screen, or an answer, is on its way. */
import { useState } from "react";
import { Image, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { BREATH_MS, startedAgo } from "@shared/loading-shape";

import genosMark from "../../../assets/genos-mark.png";
import { EASE_IN_OUT } from "./light";

const BREATH = {
    "0%": { transform: [{ scale: 0.94 }] },
    "50%": { transform: [{ scale: 1.05 }] },
    "100%": { transform: [{ scale: 0.94 }] },
};

export function BreathingMark({
    size = 44,
    style,
}: {
    /** Its width. */
    size?: number;
    style?: StyleProp<ViewStyle>;
}) {
    const still = useReducedMotion();
    const [delay] = useState(() => startedAgo(BREATH_MS));
    return (
        <Animated.View
            testID="breathing-mark"
            pointerEvents="none"
            style={[
                { alignItems: "center" },
                style,
                still
                    ? null
                    : {
                          animationName: BREATH,
                          animationDuration: BREATH_MS,
                          animationDelay: delay,
                          animationIterationCount: "infinite",
                          animationTimingFunction: EASE_IN_OUT,
                      },
            ]}
        >
            <Image source={genosMark} style={{ width: size, height: (size * 42) / 44 }} />
        </Animated.View>
    );
}
