import { render, screen } from "@testing-library/react-native";
import { StyleSheet, type ViewStyle } from "react-native";

import { Message } from "@/components/message-view";

test("a message stands a third down its place, so it looks centred under a title", async () => {
    await render(<Message title="No chats yet" />);
    const grow = screen.root?.children.map((child) =>
        typeof child === "string" ? null : StyleSheet.flatten(child.props.style as ViewStyle)
    );
    expect(grow?.[0]?.flexGrow).toBe(1);
    expect(grow?.at(-1)?.flexGrow).toBe(2);
});
