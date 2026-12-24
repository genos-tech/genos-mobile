import { act, renderHook } from "@testing-library/react-native";

import { useSize } from "@/platform/size";

/** A committed view of the given size. */
const view = (width: number, height: number) => ({
    measure: (done: (...place: [number, number, number, number, number, number]) => void) =>
        done(0, 0, width, height, 0, 0),
});

test("the first size is known without a layout event, which can get lost", async () => {
    const onSize = jest.fn();
    const { result } = await renderHook(() => useSize(onSize));
    await act(async () => result.current.ref(view(320, 44)));
    expect(onSize.mock.calls).toEqual([[{ width: 320, height: 44 }]]);
});

test("later sizes come with events; no size yet is not a size", async () => {
    const onSize = jest.fn();
    const { result } = await renderHook(() => useSize(onSize));
    await act(async () => result.current.ref(view(0, 0)));
    expect(onSize).not.toHaveBeenCalled();
    const layout = { x: 0, y: 0, width: 320, height: 88 };
    await act(async () => result.current.onLayout({ nativeEvent: { layout } } as never));
    expect(onSize.mock.calls).toEqual([[{ width: 320, height: 88 }]]);
});
