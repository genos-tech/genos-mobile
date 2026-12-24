import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { FlatList, LayoutChangeEvent, NativeScrollEvent } from "react-native";

/** The list has to draw and measure the rows before it can go to one. */
const AGAIN_MS = 50;
const MOST_TRIES = 20;
/** A message that fills the screen starts this much of it from the top. */
const ABOVE = 1 / 8;

/** Where a row goes: 0.5 is the middle, and a tall one is read from its start. */
export function placeFor(row: number, screen: number, inverted: boolean): number {
    const free = screen - row;
    if (!screen || !free || free / 2 >= screen * ABOVE) return 0.5;
    const start = (screen * ABOVE) / free;
    return inverted ? 1 - start : start;
}

/**
 * Brings one row of a list to the middle of the screen, once. `index` is null as long as there is
 * no such row. The list tells it `failed` (as `onScrollToIndexFailed`), `scrolled` and `drawn` (the
 * height of all it holds); the row tells its height, `measured`.
 */
export function usePlace<T>(
    list: RefObject<FlatList<T> | null>,
    index: number | null,
    inverted = false
) {
    const [placed, setPlaced] = useState(false);
    const missed = useRef(false);
    const size = useRef({ row: 0, screen: 0, all: 0, offset: 0 });
    const row = useRef(index);
    useEffect(() => {
        row.current = index;
    }, [index]);

    const wanted = index !== null && !placed;
    useEffect(() => {
        if (!wanted) return;
        let [tries, before] = [0, ""];
        const timer = setInterval(() => {
            const now = size.current;
            const pastEnd = now.all > 0 && now.offset + now.screen > now.all + 1;
            tries += 1;
            // The last try went well, and nothing was measured since that would move it.
            const known = [now.all, now.row, now.screen].join();
            const still = before === known;
            if (still || tries >= MOST_TRIES) {
                // The system would leave an empty half of the screen after the last row.
                if (pastEnd) list.current?.scrollToEnd({ animated: false });
                // Seen a little off is better than never seen.
                setPlaced(true);
                return;
            }
            missed.current = false;
            if (row.current !== null) {
                list.current?.scrollToIndex({
                    index: row.current,
                    viewPosition: placeFor(now.row, now.screen, inverted),
                    animated: false,
                });
            }
            before = missed.current ? "" : known;
        }, AGAIN_MS);
        return () => clearInterval(timer);
    }, [wanted, list, inverted]);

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
    const scrolled = useCallback((e: NativeScrollEvent) => {
        size.current.offset = e.contentOffset.y;
        size.current.screen = e.layoutMeasurement.height;
    }, []);
    const drawn = useCallback((height: number) => {
        size.current.all = height;
    }, []);
    const measured = useCallback((e: LayoutChangeEvent) => {
        size.current.row = e.nativeEvent.layout.height;
    }, []);
    return { placed, failed, scrolled, drawn, measured };
}
