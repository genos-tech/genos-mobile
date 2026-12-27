import { act, render } from "@testing-library/react-native";
import type { RefObject } from "react";
import { type FlatList, type HostInstance, Keyboard } from "react-native";

import { FieldInView, useShowField } from "@/features/tasks/field-in-view";

type Show = ReturnType<typeof useShowField>;

/** Something on the screen: where it begins and how high it is. */
const at = (y: number, height: number) => ({
    measureInWindow: (tell: (x: number, y: number, width: number, height: number) => void) =>
        tell(0, y, 390, height),
});

/** A list from 0 to `bottom`, scrolled by 300, of which something covers the last 80. */
async function setup(bottom: () => number) {
    const scrollToOffset = jest.fn();
    const frame = { measureInWindow: (tell: never) => at(0, bottom()).measureInWindow(tell) };
    const list = { current: { getNativeScrollRef: () => frame, scrollToOffset } };
    const content = { current: at(-300, 2000) };
    let show: Show = () => {};
    const Inside = () => {
        show = useShowField();
        return null;
    };
    const view = await render(
        <FieldInView
            list={list as unknown as RefObject<FlatList | null>}
            content={content as unknown as RefObject<HostInstance | null>}
            covered={80}
        >
            <Inside />
        </FieldInView>
    );
    return { show: (field: unknown) => show(field as Parameters<Show>[0]), scrollToOffset, view };
}

let shown = () => {};
beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Keyboard, "isVisible").mockReturnValue(false);
    jest.spyOn(Keyboard, "addListener").mockImplementation(((_: string, run: () => void) => {
        shown = run;
        return { remove: () => (shown = () => {}) };
    }) as never);
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

test("a field that the keyboard covers comes up over it and the field for comments", async () => {
    let bottom = 800;
    const { show, scrollToOffset } = await setup(() => bottom);
    show(at(600, 44));
    await wait(1000);
    // Without a keyboard it can be seen.
    expect(scrollToOffset).not.toHaveBeenCalled();
    bottom = 460;
    shown();
    await wait(100);
    // 600 + 44 and a little room, up to 460 - 80, from where the list was.
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 300 + 280, animated: true });
});

test("a field in view stays where it is, and one that is gone moves nothing", async () => {
    const { show, scrollToOffset, view } = await setup(() => 460);
    show(at(200, 44));
    show(null);
    show(at(0, 0));
    await wait(1000);
    show(at(600, 44));
    await view.unmount();
    await wait(1000);
    expect(scrollToOffset).not.toHaveBeenCalled();
});
