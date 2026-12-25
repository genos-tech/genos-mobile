import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import TabsLayout from "@/app/(tabs)/_layout";

let mockSegments: string[] = [];
jest.mock("expo-router", () => ({ useSegments: () => mockSegments }));
jest.mock("expo-router/native-tabs", () => {
    const { Text } = jest.requireActual("react-native");
    const NativeTabs = ({ hidden }: { hidden: boolean; children: ReactNode }) => (
        <Text>{hidden ? "no bar" : "bar"}</Text>
    );
    return {
        NativeTabs: Object.assign(NativeTabs, {
            BottomAccessory: () => null,
            Trigger: Object.assign(() => null, {
                Icon: () => null,
                Label: () => null,
                Badge: () => null,
            }),
        }),
    };
});
jest.mock("@/features/navigation/genos-line", () => ({ GenosLine: () => null }));
jest.mock("@/features/chats/use-chats", () => ({ useUnreadChats: () => 0 }));
jest.mock("@/features/inbox/use-inbox", () => ({ useInboxCount: () => 0 }));

const CHAT = ["(tabs)", "(chats)", "chat", "[id]"];
const CHATS = ["(tabs)", "(chats)"];

async function goes(...ways: string[][]) {
    mockSegments = ways[0]!;
    await render(<TabsLayout />);
    for (const way of ways.slice(1)) {
        mockSegments = way;
        await screen.rerender(<TabsLayout />);
    }
}

test.each([
    ["is there on a list", [CHATS], "bar"],
    ["leaves room for the field of a chat", [CHATS, CHAT], "no bar"],
    ["stays away while a sheet lies over the chat", [CHAT, ["emoji"]], "no bar"],
    ["stays there while a sheet lies over a list", [CHATS, ["account"]], "bar"],
    ["comes back when the chat was left from a sheet", [CHAT, ["emoji"], CHATS], "bar"],
])("the tab bar %s", async (_, ways, said) => {
    await goes(...ways);
    expect(screen.getByText(said)).toBeTruthy();
});
