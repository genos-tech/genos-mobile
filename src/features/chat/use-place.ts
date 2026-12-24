import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { FlatList } from "react-native";

/** The list has to draw and measure the rows before it can go to one. */
const AGAIN_MS = 50;
const MOST_TRIES = 20;

/**
 * Brings one row of a list to the middle of the screen, once. `index` is null as long as there is
 * no such row. Give the list `failed` as its `onScrollToIndexFailed`.
 */
export function usePlace<T>(list: RefObject<FlatList<T> | null>, index: number | null) {
    const [placed, setPlaced] = useState(false);
    const missed = useRef(false);
    const row = useRef(index);
    useEffect(() => {
        row.current = index;
    }, [index]);

    const wanted = index !== null && !placed;
    useEffect(() => {
        if (!wanted) return;
        let tries = 0;
        const timer = setInterval(() => {
            tries += 1;
            missed.current = false;
            if (row.current !== null) {
                list.current?.scrollToIndex({
                    index: row.current,
                    viewPosition: 0.5,
                    animated: false,
                });
            }
            // Seen a little off is better than never seen.
            if (!missed.current || tries >= MOST_TRIES) setPlaced(true);
        }, AGAIN_MS);
        return () => clearInterval(timer);
    }, [wanted, list]);

    const failed = useCallback(
        (info: { index: number; averageItemLength: number }) => {
            missed.current = true;
            // Near it, so the rows around it are drawn.
            list.current?.scrollToOffset({
                offset: info.averageItemLength * info.index,
                animated: false,
            });
        },
        [list]
    );
    return { placed, failed };
}
