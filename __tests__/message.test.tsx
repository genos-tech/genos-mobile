import { render, screen } from "@testing-library/react-native";
import { Dimensions, StyleSheet, type ViewStyle } from "react-native";

import { EmptyPlace, Message } from "@/components/message-view";

test("a message stands a third down its place, so it looks centred under a title", async () => {
    await render(<Message title="No chats yet" />);
    const grow = screen.root?.children.map((child) =>
        typeof child === "string" ? null : StyleSheet.flatten(child.props.style as ViewStyle)
    );
    expect(grow?.[0]?.flexGrow).toBe(1);
    expect(grow?.at(-1)?.flexGrow).toBe(2);
});

// On top of this come the bars the system leaves room for and what stands above a list. With all
// of them it must still fit, or an empty screen can be scrolled into nothing.
test("an empty screen's place is well short of the screen", async () => {
    await render(
        <EmptyPlace>
            <Message title="No chats yet" />
        </EmptyPlace>
    );
    const { height } = Dimensions.get("window");
    const place = StyleSheet.flatten(screen.root?.props.style as ViewStyle);
    expect(place?.minHeight).toBeGreaterThan(height * 0.4);
    expect(place?.minHeight).toBeLessThan(height * 0.6);
});
