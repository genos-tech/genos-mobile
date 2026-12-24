import { act, renderHook } from "@testing-library/react-native";
import type { FlatList, HostInstance, LayoutChangeEvent, NativeScrollEvent } from "react-native";

import { placeFor, usePlace } from "@/features/chat/use-place";
import { readFrom } from "@/platform/screen-reader";

jest.mock("@/platform/screen-reader", () => ({ readFrom: jest.fn(() => () => {}) }));
const read = jest.mocked(readFrom);

beforeEach(() => {
    jest.useFakeTimers();
    read.mockClear();
});
afterEach(() => jest.useRealTimers());

const SCREEN = 800;
/** Where the top of a row is seen, counted from the top of the screen. */
const top = (row: number, inverted: boolean) => {
    const free = (SCREEN - row) * placeFor(row, SCREEN, inverted);
    return inverted ? SCREEN - row - free : free;
};

test.each([true, false])(
    "a short row in the middle, a tall one from its start: %s",
    (inverted) => {
        expect(placeFor(100, SCREEN, inverted)).toBe(0.5);
        for (const row of [700, 799, 801, 3_000]) expect(top(row, inverted)).toBeCloseTo(100);
        // Nothing is measured yet, or it fills the screen exactly.
        expect(placeFor(100, 0, inverted)).toBe(0.5);
        expect(placeFor(SCREEN, SCREEN, inverted)).toBe(0.5);
    }
);

/** A list of rows of 100 that draws `drawn` of them, and ten more each time it is moved. */
async function setup(rows: number, index: number, drawnFirst = 10) {
    let drawn = Math.min(drawnFirst, rows);
    const moves: string[] = [];
    let hook: ReturnType<typeof usePlace>;
    const told = (offset: number) => {
        moves.push(String(offset));
        hook.scrolled({
            contentOffset: { y: offset },
            layoutMeasurement: { height: SCREEN },
        } as NativeScrollEvent);
        drawn = Math.min(rows, drawn + 10);
        hook.drawn(drawn * 100);
    };
    const list = {
        scrollToIndex: (to: { index: number; viewPosition: number }) => {
            if (to.index >= drawn) hook.failed({ index: to.index, averageItemLength: 100 });
            else told(to.index * 100 - to.viewPosition * (SCREEN - 100));
        },
        scrollToOffset: (to: { offset: number }) => told(to.offset),
        scrollToEnd: () => moves.push("end"),
    } as unknown as FlatList<unknown>;
    const view = await renderHook(() => usePlace({ current: list }, index));
    hook = view.result.current;
    hook.measured({ nativeEvent: { layout: { height: 100 } } } as LayoutChangeEvent);
    await act(() => jest.advanceTimersByTime(3_000));
    return { placed: view.result.current.placed, moves };
}

test("a row that is not drawn yet is reached once the rows before it are", async () => {
    const { placed, moves } = await setup(100, 35);
    expect(placed).toBe(true);
    expect(moves.at(-1)).toBe(String(3_500 - 350));
});

test("one of the last rows: no empty half of a screen below it", async () => {
    const { placed, moves } = await setup(20, 19, 20);
    expect(placed).toBe(true);
    expect(moves.at(-1)).toBe("end");
});

test("the reader is taken to the row once, and again only for a new list", async () => {
    const list = { scrollToIndex: jest.fn(), scrollToOffset: jest.fn(), scrollToEnd: jest.fn() };
    const ref = { current: list as unknown as FlatList<unknown> };
    const view = await renderHook(
        ({ index, gone }: { index: number | null; gone: boolean }) =>
            usePlace(ref, index, true, gone),
        { initialProps: { index: 3, gone: false } as { index: number | null; gone: boolean } }
    );
    const row = {} as HostInstance;
    view.result.current.mark.current = row;
    await act(() => jest.advanceTimersByTime(3_000));
    expect(view.result.current.placed).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]![0]()).toBe(row);
    // The message moves in the list, or is deleted: whoever reads stays where they are.
    for (const index of [9, null, 9]) await view.rerender({ index, gone: false });
    await act(() => jest.advanceTimersByTime(3_000));
    expect(read).toHaveBeenCalledTimes(1);
    const before = list.scrollToIndex.mock.calls.length;
    await view.rerender({ index: null, gone: true });
    expect(view.result.current.placed).toBe(false);
    await view.rerender({ index: 2, gone: false });
    await act(() => jest.advanceTimersByTime(3_000));
    expect(list.scrollToIndex.mock.calls.length).toBeGreaterThan(before);
    expect(view.result.current.placed).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
});
