import { type RefObject, useCallback, useRef } from "react";
import type { HostInstance, LayoutChangeEvent } from "react-native";

export type Size = { width: number; height: number };

type View = Pick<HostInstance, "measure">;
/** A list is as large as the view it scrolls in. */
type List = { getNativeScrollRef(): View | null | undefined };

/**
 * Tells a view's size when it is first on screen and whenever it changes. Spread the result on the
 * view: `<View {...useSize(setSize)} />`. Use this instead of `onLayout` for anything that must
 * not be missed.
 *
 * React Native can lose the first `onLayout` of a whole screen: when the system changes something
 * at the same moment, it repeats its work on views that already have their place, and reports
 * none of them. So the first size is read, not waited for. The same size may be told twice.
 *
 * A view that needs a ref of its own passes it as `ownRef`: a view takes only one.
 */
export function useSize<V extends View | List = View | List>(
    onSize: ((size: Size) => void) | undefined,
    ownRef?: RefObject<V | null>
) {
    const first = useRef(onSize);
    /** Called once the view and its place are committed. */
    const ref = useCallback(
        (view: V | null) => {
            if (ownRef) ownRef.current = view;
            const measured =
                view && ("measure" in view ? (view as View) : view.getNativeScrollRef());
            measured?.measure((_x, _y, width, height) => {
                // Nothing yet: its place comes later, with an event.
                if (width || height) first.current?.({ width, height });
            });
        },
        [ownRef]
    );
    const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
        onSize?.({ width: layout.width, height: layout.height });
    return { ref, onLayout };
}
