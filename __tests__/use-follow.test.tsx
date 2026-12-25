import { act, renderHook } from "@testing-library/react-native";

import { useFollow } from "@/features/ask/use-follow";

const scrollTo = jest.fn();
interface Props {
    question?: string;
    news?: string;
}

async function setup(first: Props = { question: "a" }) {
    const { result, rerender } = await renderHook(
        ({ question, news = "" }: Props) => useFollow(question, news),
        { initialProps: first }
    );
    result.current.list.current = { scrollTo } as never;
    const place = async (content: number, question: number) => {
        await act(() => {
            result.current.onLast({ nativeEvent: { layout: { y: question } } } as never);
            result.current.onContent(300, content);
        });
    };
    const scrolled = (y: number) =>
        act(() => result.current.onScroll({ nativeEvent: { contentOffset: { y } } } as never));
    await act(() => result.current.onSize({ width: 300, height: 500 }));
    return { hook: result, rerender, place, scrolled };
}
const last = () => scrollTo.mock.calls.at(-1)?.[0] as unknown;

beforeEach(() => scrollTo.mockClear());

test("goes to the end while an answer grows, and stays once its question is at the top", async () => {
    const { rerender, place } = await setup();
    await place(400, 16);
    expect(scrollTo).not.toHaveBeenCalled();
    // The next question is a move that the person made happen; the text that follows is not.
    await rerender({ question: "b" });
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
    await rerender({ question: "b" });
    await place(1000, 700);
    expect(last()).toMatchObject({ y: 500 });
});

test("so does a scroll without a touch, such as a screen reader's", async () => {
    const { place, scrolled } = await setup();
    await place(1000, 900);
    expect(last()).toMatchObject({ y: 500 });
    // On its way there, and there.
    for (const y of [200, 450, 500]) await scrolled(y);
    await place(1100, 900);
    expect(last()).toMatchObject({ y: 600 });
    await scrolled(600);
    // The content became shorter, and the system moved the list with it.
    await place(1050, 900);
    await scrolled(550);
    await place(1200, 900);
    expect(last()).toMatchObject({ y: 700 });
    await scrolled(700);
    scrollTo.mockClear();
    await scrolled(100);
    await place(1300, 900);
    expect(scrollTo).not.toHaveBeenCalled();
});

test("what follows a no is shown below a long answer, not its question", async () => {
    const { hook, rerender, place, scrolled } = await setup();
    await place(3000, 16);
    await act(() => hook.current.onTouch());
    await scrolled(2500);
    await rerender({ question: "a", news: "reject" });
    await place(2900, 16);
    expect(last()).toMatchObject({ y: 2400 });
    await place(3100, 16);
    expect(last()).toMatchObject({ y: 2600 });
    // The new text is near the top now, so it grows below.
    await place(5000, 16);
    expect(last()).toMatchObject({ y: 2900 - 88 });
});

test("a new conversation starts at the top", async () => {
    const { rerender, place, hook, scrolled } = await setup();
    await place(3000, 2000);
    await scrolled(1992);
    await rerender({ question: undefined });
    await act(() => hook.current.onContent(300, 900));
    expect(last()).toMatchObject({ y: 0 });
});
