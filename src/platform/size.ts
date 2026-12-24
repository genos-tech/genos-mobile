import { useCallback, useRef } from "react";
import type { HostInstance, LayoutChangeEvent } from "react-native";

/** DIAGNOSIS */
export const source = { how: "" };

export type Size = { width: number; height: number };

/**
 * Tells a view's size when it is first on screen and whenever it changes. Spread the result on the
 * view: `<View {...useSize(setSize)} />`. Use this instead of `onLayout` for anything that must
 * not be missed.
 *
 * React Native can lose the first `onLayout` of a whole screen: when the system changes something
 * at the same moment, it repeats its work on views that already have their place, and reports
 * none of them. So the first size is read, not waited for. The same size may be told twice.
 */
export function useSize(onSize: ((size: Size) => void) | undefined) {
    const first = useRef(onSize);
    /** Called once the view and its place are committed. */
    const ref = useCallback((view: Pick<HostInstance, "measure"> | null) => {
        view?.measure((_x, _y, width, height) => {
            // Nothing yet: its place comes later, with an event.
            source.how = "read";
            if (width || height) first.current?.({ width, height });
        });
    }, []);
    const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
        source.how = "event";
        onSize?.({ width: layout.width, height: layout.height });
    };
    return { ref, onLayout };
}
