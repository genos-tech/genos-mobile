import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { Pressable, Text } from "react-native";

import { closeSwiped, type RowAction, spokenActions, Swipe } from "@/components/swipe";

import { CANCELED, swipe } from "./helpers/swipes";

jest.mock("expo-haptics", () => ({
    impactAsync: jest.fn(async () => {}),
    selectionAsync: jest.fn(async () => {}),
    ImpactFeedbackStyle: { Light: "light" },
    NotificationFeedbackType: {},
}));

const did: string[] = [];
const action = (key: string): RowAction => ({
    key,
    title: key,
    icon: "bell",
    color: "info",
    run: () => void did.push(key),
});
const onPress = jest.fn();
beforeEach(() => {
    did.length = 0;
    jest.clearAllMocks();
});

const rows = (count = 1, trailing = [action("mute"), action("pin")], leading = [action("read")]) =>
    render(
        <>
            {Array.from({ length: count }, (_, index) => (
                <Swipe key={index} leading={leading} trailing={trailing}>
                    <Pressable
                        accessibilityRole="button"
                        onPress={onPress}
                        {...spokenActions(...leading, ...trailing)}
                    >
                        <Text>{`Row ${index}`}</Text>
                    </Pressable>
                </Swipe>
            ))}
        </>
    );
const behind = (name: string) => screen.queryByText(name, { includeHiddenElements: true });

test("a short swipe shows the actions; one of them runs once and the row closes", async () => {
    await rows();
    expect(behind("mute")).toBeNull();
    await swipe(0, -20, -120);
    expect(did).toEqual([]);
    await fireEvent.press(behind("pin")!);
    expect(did).toEqual(["pin"]);
    expect(screen.queryByTestId("close-swiped")).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
});

test("a long swipe does the first action, with one vibration where it catches", async () => {
    await rows();
    await swipe(0, -20, -300, -500, -600);
    expect(did).toEqual(["mute"]);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    // The row is back in its place.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 900)));
    await swipe(0, 20, 700);
    expect(did).toEqual(["mute", "read"]);
});

test("a finger that comes back does nothing", async () => {
    await rows();
    await swipe(0, -20, -600, -20);
    expect(did).toEqual([]);
    expect(screen.queryByTestId("close-swiped")).toBeNull();
});

test("a finger that goes over to the other side does nothing there", async () => {
    await rows();
    await swipe(0, -20, -120, 700);
    expect(did).toEqual([]);
    expect(behind("read")).toBeNull();
    expect(screen.queryByTestId("close-swiped")).toBeNull();
});

test("a long swipe that the system takes away does nothing", async () => {
    await rows();
    await swipe(0, -20, -600, CANCELED);
    expect(did).toEqual([]);
    expect(screen.queryByTestId("close-swiped")).toBeNull();
});

test("a side without actions does not move", async () => {
    await rows(1, [action("mute")], []);
    await swipe(0, 20, 700);
    expect(did).toEqual([]);
    expect(behind("mute")).toBeNull();
    await swipe(0, 20, -700);
    expect(did).toEqual([]);
});

test("an open row closes with a tap on it, with a scroll, and when another one opens", async () => {
    await rows(2);
    await swipe(0, -20, -120);
    await fireEvent.press(screen.getByTestId("close-swiped"));
    expect(screen.queryByTestId("close-swiped")).toBeNull();
    expect(onPress).not.toHaveBeenCalled();
    await swipe(0, -20, -120);
    await swipe(1, -20, -120);
    expect(screen.getAllByTestId("close-swiped")).toHaveLength(1);
    await act(async () => closeSwiped());
    expect(screen.queryByTestId("close-swiped")).toBeNull();
});

test("beside an open row a tap only closes it; the next one opens the row", async () => {
    await rows(2);
    /** Whether the row keeps a touch from what is on it, which the system asks from the outside in. */
    const takes = (index: number) => {
        let view = screen.getByText(`Row ${index}`, { includeHiddenElements: true }).parent;
        while (view && !view.props.onStartShouldSetResponderCapture) view = view.parent;
        return view!.props as {
            onStartShouldSetResponderCapture: () => boolean;
            onResponderGrant: () => void;
        };
    };
    expect(takes(1).onStartShouldSetResponderCapture()).toBe(false);
    await swipe(0, -20, -120);
    expect(takes(0).onStartShouldSetResponderCapture()).toBe(false);
    expect(takes(1).onStartShouldSetResponderCapture()).toBe(true);
    await act(async () => takes(1).onResponderGrant());
    expect(screen.queryByTestId("close-swiped")).toBeNull();
    expect(takes(1).onStartShouldSetResponderCapture()).toBe(false);
    // Nor after a finger that came back, or a long swipe.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 900)));
    await swipe(0, -20, -120, -4);
    expect(takes(1).onStartShouldSetResponderCapture()).toBe(false);
    await swipe(0, -20, -600);
    expect(did).toEqual(["mute"]);
    expect(takes(1).onStartShouldSetResponderCapture()).toBe(false);
});

test("a screen reader has the same actions", async () => {
    await rows();
    const row = screen.getByRole("button");
    expect(row.props.accessibilityActions).toEqual([
        { name: "read", label: "read" },
        { name: "mute", label: "mute" },
        { name: "pin", label: "pin" },
    ]);
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "pin" } });
    expect(did).toEqual(["pin"]);
});
