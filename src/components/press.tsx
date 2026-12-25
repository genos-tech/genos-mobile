/**
 * What can be pressed and is no row: it gets a little smaller under the finger. A row fills with
 * color instead, or the whole screen would seem to shrink.
 */
import { useState } from "react";
import {
    type GestureResponderEvent,
    Pressable,
    type PressableProps,
    type StyleProp,
    type ViewStyle,
} from "react-native";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { EASE_OUT, motion } from "@/theme";

const Moving = Animated.createAnimatedComponent(Pressable);
const SMALLER = 0.97;

export function Press({
    style,
    dim = 0.6,
    held,
    onPressIn,
    onPressOut,
    ...props
}: Omit<PressableProps, "style"> & {
    style?: StyleProp<ViewStyle>;
    /** How much of it is left to see while it is pressed. A picture loses less. */
    dim?: number;
    /** Something else holds it down, such as its open menu. */
    held?: boolean;
}) {
    const [touched, setTouched] = useState(false);
    const still = useReducedMotion();
    const down = touched || held;
    return (
        <Moving
            {...props}
            onPressIn={(event: GestureResponderEvent) => {
                setTouched(true);
                onPressIn?.(event);
            }}
            onPressOut={(event: GestureResponderEvent) => {
                setTouched(false);
                onPressOut?.(event);
            }}
            style={[
                style,
                {
                    transform: [{ scale: down && !still ? SMALLER : 1 }],
                    transitionProperty: ["transform", "opacity"],
                    transitionDuration: motion.press,
                    transitionTimingFunction: EASE_OUT,
                },
                down ? { opacity: dim } : null,
            ]}
        />
    );
}
