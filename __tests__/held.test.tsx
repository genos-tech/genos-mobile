import { render } from "@testing-library/react-native";
import { type RefObject, useState } from "react";
import type { HostInstance } from "react-native";

import { useRow, whereIs } from "@/features/chat/held";

const at = (y: number, height = 60) =>
    ({
        measureInWindow: (tell: (...sizes: number[]) => void) => tell(0, y, 400, height),
    }) as unknown as HostInstance;
function Row({ node }: { node: HostInstance }) {
    const [row] = useState<RefObject<HostInstance>>(() => ({ current: node }));
    useRow("m1", row);
    return null;
}
const top = () => {
    let told: number | null | undefined;
    whereIs("m1", (now) => (told = now));
    return told;
};

test("the row in the chat is found again after a thread showed the same message", async () => {
    const chat = await render(<Row node={at(300)} />);
    expect(top()).toBe(300);
    const thread = await render(<Row node={at(120)} />);
    expect(top()).toBe(120);
    await thread.unmount();
    expect(top()).toBe(300);
    await chat.unmount();
    expect(top()).toBeNull();
});

test("a row that has no place on the screen is not somewhere to go", async () => {
    await render(<Row node={at(0, 0)} />);
    expect(top()).toBeNull();
});
