import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { Peekable } from "@/features/peek/peekable";

// A menu with nothing in it would still be drawn by the system: here it is named, to be looked for.
jest.mock("expo-router", () => {
    const { createElement } = jest.requireActual("react");
    const { View } = jest.requireActual("react-native");
    const part =
        (testID: string) =>
        ({ children }: { children?: unknown }) =>
            createElement(View, { testID }, typeof children === "string" ? null : children);
    return {
        Link: Object.assign(part("link"), {
            Trigger: part("trigger"),
            Preview: part("preview"),
            Menu: part("menu"),
            MenuAction: part("action"),
        }),
        Color: {},
    };
});
jest.mock("@/features/peek/peek-content", () => ({ PeekContent: () => null }));

const held = (actions?: Parameters<typeof Peekable>[0]["actions"]) =>
    render(
        <Peekable peek={{ kind: "task", id: "7" }} path="/task/7" actions={actions}>
            <Text>row</Text>
        </Peekable>
    );

test("a held row with nothing to do shows its preview and no menu", async () => {
    await held();
    expect(screen.getByTestId("preview")).toBeTruthy();
    expect(screen.queryByTestId("menu")).toBeNull();
});

test("with something to do it shows the menu", async () => {
    await held([{ key: "a", title: "Unread", icon: "bell", color: "ok", run: () => {} }]);
    expect(screen.getByTestId("menu")).toBeTruthy();
});
