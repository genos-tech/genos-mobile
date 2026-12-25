import { act, renderHook } from "@testing-library/react-native";

import { useFollow } from "@/features/ask/use-follow";

const scrollTo = jest.fn();

async function setup() {
    const { result, rerender } = await renderHook(
        ({ last }: { last: string }) => useFollow(last),
        {
            initialProps: { last: "a" },
        }
    );
    result.current.list.current = { scrollTo } as never;
    const place = async (content: number, question: number) => {
        await act(() => {
            result.current.onLast({ nativeEvent: { layout: { y: question } } } as never);
            result.current.onContent(300, content);
        });
    };
    await act(() => result.current.onSize({ width: 300, height: 500 }));
    return { hook: result, rerender, place };
}
const last = () => scrollTo.mock.calls.at(-1)?.[0] as unknown;

beforeEach(() => scrollTo.mockClear());

test("goes to the end while an answer grows, and stays once its question is at the top", async () => {
    const { rerender, place } = await setup();
    await place(400, 16);
    expect(scrollTo).not.toHaveBeenCalled();
    // The next question is a move that the person made happen; the text that follows is not.
    await rerender({ last: "b" });
    await place(700, 420);
    expect(last()).toEqual({ y: 200, animated: true });
    await place(800, 420);
    expect(last()).toEqual({ y: 300, animated: false });
    await place(1500, 420);
    expect(last()).toEqual({ y: 412, animated: false });
    const moves = scrollTo.mock.calls.length;
    await place(3000, 420);
    expect(scrollTo).toHaveBeenCalledTimes(moves);
});

test("a touch ends it until something new is asked", async () => {
    const { hook, rerender, place } = await setup();
    await place(700, 420);
    scrollTo.mockClear();
    await act(() => hook.current.onTouch());
    await place(900, 420);
    expect(scrollTo).not.toHaveBeenCalled();
    await rerender({ last: "b" });
    await place(1000, 700);
    expect(last()).toMatchObject({ y: 500 });
});
