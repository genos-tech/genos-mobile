import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import { GenosLine } from "@/features/navigation/genos-line";

// The system renders the accessory; in a test there is none, so only its content is tested.
jest.mock("expo-router/native-tabs", () => ({
    NativeTabs: { BottomAccessory: { usePlacement: () => "regular" } },
}));
jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "starting" }) }));
jest.mock("expo-router", () => ({
    router: { push: jest.fn() },
    usePathname: () => "/",
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
}));

test.each([
    ["Write something down…", "/capture"],
    ["Ask Genos", "/ask"],
])("the line above the tabs: %s opens %s", async (name, path) => {
    await render(<GenosLine />);
    await fireEvent.press(screen.getByRole("button", { name }));
    expect(router.push).toHaveBeenLastCalledWith(path);
});

test("in Chats writing down is a small button, not a box to write in", async () => {
    await render(<GenosLine small />);
    expect(screen.queryByText("Write something down…")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Write down" }));
    expect(router.push).toHaveBeenLastCalledWith("/capture");
    expect(screen.getByRole("button", { name: "Ask Genos" })).toBeOnTheScreen();
});
