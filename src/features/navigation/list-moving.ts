/**
 * Whether a list of a tab is being scrolled right now. At the large text sizes the line above the
 * tabs goes away for as long, so that more than one row can be read.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewProps } from "react-native";

/** A finger that lets go may still fling the list: the system says so a moment later. */
const SETTLE_MS = 250;

let moving = false;
const listeners = new Set<() => void>();

function setMoving(next: boolean): void {
    if (next === moving) return;
    moving = next;
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export const useListMoving = (): boolean => useSyncExternalStore(subscribe, () => moving);

type Scrolled = (event: NativeSyntheticEvent<NativeScrollEvent>) => void;

/** What a list hands on to its scroll view. What the list does itself on them still happens. */
export function useListMoves(
    own: Pick<
        ScrollViewProps,
        "onScrollBeginDrag" | "onScrollEndDrag" | "onMomentumScrollBegin" | "onMomentumScrollEnd"
    >
) {
    const settles = useRef<ReturnType<typeof setTimeout>>(undefined);
    const stop = () => clearTimeout(settles.current);
    // A list that is left while it still runs never says that it stopped.
    useEffect(
        () => () => {
            stop();
            setMoving(false);
        },
        []
    );
    const onScrollBeginDrag: Scrolled = (event) => {
        stop();
        setMoving(true);
        own.onScrollBeginDrag?.(event);
    };
    const onScrollEndDrag: Scrolled = (event) => {
        stop();
        settles.current = setTimeout(() => setMoving(false), SETTLE_MS);
        own.onScrollEndDrag?.(event);
    };
    const onMomentumScrollBegin: Scrolled = (event) => {
        stop();
        own.onMomentumScrollBegin?.(event);
    };
    const onMomentumScrollEnd: Scrolled = (event) => {
        setMoving(false);
        own.onMomentumScrollEnd?.(event);
    };
    return { onScrollBeginDrag, onScrollEndDrag, onMomentumScrollBegin, onMomentumScrollEnd };
}

/** For the pictures: as if a finger held a list in the middle of a scroll. */
export const showListMoving = (): void => setMoving(true);
