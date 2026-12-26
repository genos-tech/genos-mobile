import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet, Text } from "react-native";

import { ChangingSymbol, Comes } from "@/components/moves";
import { Press } from "@/components/press";
import { SendButton } from "@/components/send-button";
import { Reactions } from "@/features/chat/reactions";
import { motion } from "@/theme";

jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "starting" }) }));

type Node = { props: { style?: unknown; jestInlineStyle?: unknown }; parent: Node | null };
/** What the parts around a text or a symbol are told to do. */
const styles = (node: Node | null): Record<string, unknown>[] =>
    node
        ? [
              {
                  ...StyleSheet.flatten([node.props.style, node.props.jestInlineStyle] as never),
              } as Record<string, unknown>,
              ...styles(node.parent),
          ]
        : [];
const moving = (node: Node) =>
    styles(node).flatMap((style) => (style.animationName ? [style.animationName] : []));
const text = (words: string) => screen.getByText(words) as unknown as Node;
const group = (emoji: string, count: number) => ({ emoji, count, mine: false, names: [] });
const reactions = (...groups: ReturnType<typeof group>[]) => (
    <Reactions groups={groups} onPress={() => {}} onLongPress={() => {}} onAdd={() => {}} />
);

/** The system says that the person wants less movement. The app listens once, from the first part on. */
let tell: (on: boolean) => void = () => {};
jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((
    name: string,
    listener: (on: boolean) => void
) => {
    if (name === "reduceMotionChanged") tell = listener;
    return { remove: () => {} };
}) as never);
afterEach(() => act(async () => tell(false)));

test("nothing takes longer than a third of a second", () => {
    for (const ms of Object.values(motion)) expect(ms).toBeLessThan(300);
});

test("reactions that were there stand still; a new one and a new count move", async () => {
    const { rerender } = await render(reactions(group("👍", 1)));
    expect(moving(text("👍"))).toEqual([]);
    expect(moving(text("1"))).toEqual([]);
    await rerender(reactions(group("👍", 2), group("🎉", 1)));
    expect(moving(text("👍"))).toEqual([]);
    expect(moving(text("2"))).toHaveLength(1);
    expect(moving(text("🎉"))).toHaveLength(1);
});

test("the first reaction of a message moves too", async () => {
    const { rerender } = await render(reactions());
    await rerender(reactions(group("🎉", 1)));
    expect(moving(text("🎉"))).toHaveLength(1);
});

test("a symbol moves only when it changes", async () => {
    const symbol = (name: "circle" | "checkmark.circle") => (
        <Text testID="around">
            <ChangingSymbol name={name} size={20} />
        </Text>
    );
    const { rerender } = await render(symbol("circle"));
    const drawn = () => JSON.stringify(screen.toJSON());
    expect(drawn()).not.toContain("animationName");
    await rerender(symbol("checkmark.circle"));
    expect(drawn()).toContain("animationName");
});

test("a button gets smaller under the finger", async () => {
    await render(
        <Press accessibilityRole="button">
            <Text>Go</Text>
        </Press>
    );
    const scale = () => styles(text("Go")).find((style) => style.transform)?.transform;
    expect(scale()).toEqual([{ scale: 1 }]);
    await fireEvent(screen.getByRole("button"), "pressIn");
    expect(scale()).toEqual([{ scale: 0.97 }]);
    await fireEvent(screen.getByRole("button"), "pressOut");
    expect(scale()).toEqual([{ scale: 1 }]);
});

test("the send button cannot be pressed without words, or twice", async () => {
    const onPress = jest.fn();
    const button = (ready: boolean, busy = false) => (
        <SendButton label="Send" ready={ready} busy={busy} onPress={onPress} />
    );
    const { rerender } = await render(button(false));
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    expect(onPress).not.toHaveBeenCalled();
    await rerender(button(true));
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(button(false, true));
    expect(screen.getByRole("button", { name: "Send", busy: true })).toBeDisabled();
});

test("with less movement a thing only fades in, and a button does not shrink", async () => {
    const parts = (
        <>
            <Comes how="settle" on>
                <Text>Hello</Text>
            </Comes>
            <Press accessibilityRole="button">
                <Text>Go</Text>
            </Press>
        </>
    );
    // Heard before anything moves.
    await (await render(<Press />)).unmount();
    await act(async () => tell(true));
    await render(parts);
    const [move] = moving(text("Hello"));
    expect(JSON.stringify(move)).toContain("opacity");
    expect(JSON.stringify(move)).not.toContain("translate");
    await fireEvent(screen.getByRole("button"), "pressIn");
    const down = styles(text("Go")).find((style) => style.transform);
    expect(down).toMatchObject({ transform: [{ scale: 1 }], opacity: 0.6 });
});
