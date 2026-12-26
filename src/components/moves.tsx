/** The small movements that answer a change, for the parts that change. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "@/platform/reduced-motion";
import { EASE_OUT, motion } from "@/theme";

const MOVES = {
    /** Something new is there. */
    pop: { from: { opacity: 0, transform: [{ scale: 0.7 }] } },
    /** A number goes on. */
    tick: { from: { opacity: 0, transform: [{ translateY: 6 }] } },
    /** A message comes from the field. */
    settle: { from: { opacity: 0, transform: [{ translateY: 16 }] } },
    fade: { from: { opacity: 0 } },
};

/** Moves once, when it comes in, and only if `on` was true then. */
export function Comes({
    how,
    on,
    style,
    children,
}: {
    how: keyof typeof MOVES;
    on: boolean;
    style?: StyleProp<ViewStyle>;
    children: ReactNode;
}) {
    const still = useReducedMotion();
    const [moves] = useState(on);
    return (
        <Animated.View
            style={[
                style,
                moves && {
                    animationName: MOVES[still ? "fade" : how],
                    animationDuration: how === "settle" ? motion.move : motion.change,
                    animationTimingFunction: EASE_OUT,
                },
            ]}
        >
            {children}
        </Animated.View>
    );
}

/** Whether `value` has changed since this part came in. */
export function useChanged(value: unknown): boolean {
    const [first] = useState(value);
    const [changed, setChanged] = useState(false);
    if (!changed && value !== first) setChanged(true);
    return changed;
}

/** A symbol that says how something stands. When that changes, the new one fills its place. */
export function ChangingSymbol({ name, size, ...symbol }: SymbolViewProps & { size: number }) {
    const changed = useChanged(name);
    return (
        <Comes key={String(name)} how="pop" on={changed}>
            <SymbolView name={name} size={size} {...symbol} />
        </Comes>
    );
}
