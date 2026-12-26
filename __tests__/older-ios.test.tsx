import { fireEvent, render, screen } from "@testing-library/react-native";

import { TabToolbar } from "@/features/navigation/tab-root";

const mockPush = jest.fn();

// An iPhone without the line above the tab bar: its buttons move to the navigation bar.
jest.mock("@/platform/system", () => ({ hasTabBarAccessory: false }));
const mockCapture = { get: () => mockState, subscribe: () => () => {} };
let mockState = { items: [] as { stopped: string | null }[] };
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: { capture: mockCapture } }),
}));
jest.mock("expo-router", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a mock cannot import
    const { Pressable } = require("react-native");
    function Button({ accessibilityLabel, onPress }: Record<string, never>) {
        return <Pressable accessibilityRole="button" {...{ accessibilityLabel, onPress }} />;
    }
    const Toolbar = Object.assign(
        ({ children }: { children: React.ReactNode }) => <>{children}</>,
        { Button, Spacer: () => null }
    );
    return {
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
        useRouter: () => ({ push: mockPush }),
        Stack: { Toolbar },
    };
});

test.each([
    ["Quick capture", "/capture"],
    ["Ask Genos", "/ask"],
])("without the line, %s is in the navigation bar", async (name, path) => {
    await render(<TabToolbar search="all" />);
    await fireEvent.press(screen.getByRole("button", { name }));
    expect(mockPush).toHaveBeenLastCalledWith(path);
});

test("the search begins with the tab's kind", async () => {
    await render(<TabToolbar search="notes" />);
    await fireEvent.press(screen.getByRole("button", { name: "Search" }));
    expect(mockPush).toHaveBeenLastCalledWith("/search?scope=notes");
});

test("without the line, the button says that a text was not saved", async () => {
    mockState = { items: [{ stopped: "refused" }, { stopped: null }] };
    await render(<TabToolbar search="all" />);
    expect(
        screen.getByRole("button", { name: "Quick capture, 1 text needs a look" })
    ).toBeVisible();
});
