import { render } from "@testing-library/react-native";
import { type RefObject, useState } from "react";
import type { HostInstance } from "react-native";

import { useRow, whereIs } from "@/features/chat/held";

const at = (y: number, height = 60) =>
    ({
        measureInWindow: (tell: (...sizes: number[]) => void) => tell(0, y, 400, height),
    }) as unknown as HostInstance;
function Row({ node, joined = false }: { node: HostInstance; joined?: boolean }) {
    const [row] = useState<RefObject<HostInstance>>(() => ({ current: node }));
    useRow("m1", row, joined);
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

test("it is known whether the row says who wrote the message", async () => {
    const joined = () => {
        let told: boolean | undefined;
        whereIs("m1", (_, now) => (told = now));
        return told;
    };
    const row = await render(<Row node={at(300)} joined />);
    expect(joined()).toBe(true);
    await row.rerender(<Row node={at(300)} />);
    expect(joined()).toBe(false);
});

test("a row in the chat that begins to say who wrote it stays under the thread", async () => {
    const chat = await render(<Row node={at(300)} joined />);
    await render(<Row node={at(120)} />);
    await chat.rerender(<Row node={at(300)} />);
    expect(top()).toBe(120);
});

test("a row that has no place on the screen is not somewhere to go", async () => {
    await render(<Row node={at(0, 0)} />);
    expect(top()).toBeNull();
});
