import { act, render, renderHook, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";

import TabsLayout from "@/app/(tabs)/_layout";
import { useListMoves } from "@/features/navigation/list-moving";

let mockSegments: string[] = [];
let mockLarge = false;
jest.mock("@/theme/large-text", () => ({
    ...jest.requireActual("@/theme/large-text"),
    useLargeText: () => mockLarge,
}));
jest.mock("@/platform/system", () => ({
    ...jest.requireActual("@/platform/system"),
    hasTabBarAccessory: true,
}));
jest.mock("expo-router", () => ({ useSegments: () => mockSegments }));
jest.mock("expo-router/native-tabs", () => {
    const { Text } = jest.requireActual("react-native");
    const NativeTabs = ({ hidden, children }: { hidden: boolean; children: ReactNode }) => (
        <>
            <Text>{hidden ? "no bar" : "bar"}</Text>
            {children}
        </>
    );
    return {
        NativeTabs: Object.assign(NativeTabs, {
            BottomAccessory: () => <Text>line</Text>,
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

test.each([
    ["steps aside for a scroll at large text", true, null],
    ["stays during a scroll at the usual sizes", false, "line"],
])("the line above the tabs %s", async (_, large, during) => {
    jest.useFakeTimers();
    mockLarge = large;
    mockSegments = CHATS;
    const { result } = await renderHook(() => useListMoves({}));
    await render(<TabsLayout />);
    const event = {} as NativeSyntheticEvent<NativeScrollEvent>;
    await act(() => result.current.onScrollBeginDrag(event));
    expect(screen.queryByText("line") === null).toBe(during === null);
    await act(() => {
        result.current.onScrollEndDrag(event);
        jest.runAllTimers();
    });
    expect(screen.getByText("line")).toBeTruthy();
    jest.useRealTimers();
});
