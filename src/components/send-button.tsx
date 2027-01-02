/** The one round button to send, in a chat and in quick capture. It wakes up when there is something. */
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, StyleSheet, type StyleProp, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { colors, EASE_OUT, MIN_TOUCH, motion } from "@/theme";

import { Press } from "./press";

export function SendButton({
    label,
    icon = "arrow.up",
    ready,
    busy,
    onSheet,
    onPress,
    style,
}: {
    label: string;
    icon?: "arrow.up" | "checkmark" | "arrow.clockwise" | "stop.fill";
    ready: boolean;
    /** It is on its way: the button shows it and takes no second press. */
    busy: boolean;
    /** A sheet stands out from the screen under it, and the usual ground would be lost on it. */
    onSheet?: boolean;
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
}) {
    const still = useReducedMotion();
    const awake = ready || busy;
    const mark = (color: "onAccent" | "textTertiary") => (
        <SymbolView
            name={icon}
            weight="semibold"
            tintColor={colors[color]}
            // A filled square looks larger than an arrow.
            size={icon === "stop.fill" ? 14 : 18}
        />
    );
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !ready, busy }}
            disabled={!ready}
            onPress={onPress}
            dim={0.7}
            style={[{ minWidth: MIN_TOUCH, minHeight: MIN_TOUCH }, style]}
        >
            <View style={[circle, { backgroundColor: onSheet ? colors.sheetFill : colors.fill2 }]}>
                {mark("textTertiary")}
            </View>
            <Animated.View
                style={[
                    StyleSheet.absoluteFill,
                    circle,
                    {
                        backgroundColor: colors.accent,
                        opacity: awake ? 1 : 0,
                        transform: [{ scale: awake || still ? 1 : 0.8 }],
                        transitionProperty: ["opacity", "transform"],
                        transitionDuration: motion.change,
                        transitionTimingFunction: EASE_OUT,
                    },
                ]}
            >
                {busy ? <ActivityIndicator color={colors.onAccent} /> : mark("onAccent")}
            </Animated.View>
        </Press>
    );
}

/** Room all round inside the touch area, so that the circle does not lie on a field's rim. */
const ROOM = 4;
const SIZE = MIN_TOUCH - ROOM * 2;

const circle = {
    width: SIZE,
    height: SIZE,
    margin: ROOM,
    borderRadius: SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
} as const;
