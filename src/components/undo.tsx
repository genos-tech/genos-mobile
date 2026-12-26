/**
 * What was just done to a row that may have left its list, and the way back, for a few seconds. It
 * is in the line above the tab bar, where quick capture says the same of what it saved.
 */
import { useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";
import Animated, { FadeInDown, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Press } from "./press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce, noticeMs } from "@/platform/screen-reader";
import { hasTabBarAccessory } from "@/platform/system";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

interface Done {
    text: string;
    /** Null: there is nothing to take back. */
    undo: (() => void) | null;
}

const COMES = FadeInDown.duration(200).reduceMotion(ReduceMotion.System);
const GOES = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

let now: Done | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const set = (next: Done | null) => {
    clearTimeout(timer);
    now = next;
    if (next) timer = setTimeout(() => set(null), noticeMs());
    listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

/** What it returns takes the offer back, for something that then did not happen. */
export function offerUndo(text: string, undo: () => void): () => void {
    const done = { text, undo };
    set(done);
    announce(text);
    return () => {
        if (now === done) set(null);
    };
}

/** Says what happened, in the same place, where the row itself does not show it. */
export function tellDone(text: string): void {
    set({ text, undo: null });
    announce(text);
}

/** It names something of the team that is left. */
export const forgetUndo = () => set(null);

export function useUndo(): Done | null {
    const done = useSyncExternalStore(subscribe, () => now);
    return (
        done && {
            text: done.text,
            undo:
                done.undo &&
                (() => {
                    set(null);
                    done.undo?.();
                }),
        }
    );
}

/**
 * On a system without a line above the tab bar: at the bottom of the list. With `over`, which is
 * how much of the end of the list is covered, on every system: that screen has no tab bar.
 */
export function UndoBar({ over }: { over?: number }) {
    const t = useMessages();
    const insets = useSafeAreaInsets();
    const done = useUndo();
    // Not in another screen, or later in this one.
    useEffect(() => () => set(null), []);
    if (hasTabBarAccessory && over === undefined) return null;
    if (!done) return null;
    return (
        <View
            pointerEvents="box-none"
            style={{
                position: "absolute",
                start: spacing.md,
                end: spacing.md,
                bottom: over ?? insets.bottom + spacing.sm,
                alignItems: "center",
            }}
        >
            <Animated.View
                entering={COMES}
                exiting={GOES}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    minHeight: MIN_TOUCH,
                    paddingStart: spacing.md,
                    borderRadius: radius.full,
                    backgroundColor: colors.text,
                }}
            >
                <ThemedText
                    variant="secondary"
                    style={{
                        flexShrink: 1,
                        color: colors.background,
                        paddingVertical: spacing.sm,
                    }}
                >
                    {done.text}
                </ThemedText>
                {done.undo ? (
                    <Press
                        accessibilityRole="button"
                        onPress={() => {
                            haptics.selection();
                            done.undo?.();
                        }}
                        style={{
                            minWidth: MIN_TOUCH,
                            minHeight: MIN_TOUCH,
                            justifyContent: "center",
                            paddingHorizontal: spacing.md,
                        }}
                    >
                        <ThemedText
                            variant="secondary"
                            style={{ fontWeight: "700", color: colors.background }}
                        >
                            {t.capture.undo}
                        </ThemedText>
                    </Press>
                ) : (
                    <View style={{ width: spacing.md }} />
                )}
            </Animated.View>
        </View>
    );
}
