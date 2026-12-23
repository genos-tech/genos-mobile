import { renderRouter } from "expo-router/testing-library";
import { act } from "@testing-library/react-native";
import { router, Stack } from "expo-router";

import { useScreenOpened } from "@/features/navigation/use-screen-opened";
import { markScreenOpened } from "@/platform/simulator-check";

jest.mock("@/platform/simulator-check", () => ({ markScreenOpened: jest.fn() }));

function screenNamed(name: string) {
    return function Screen() {
        useScreenOpened(name);
        return null;
    };
}

// What the simulator job reads is the last record, so it must be the screen in front.
test("the screen in front is the one recorded, also after going back", async () => {
    await renderRouter({
        _layout: () => <Stack />,
        index: screenNamed("first"),
        second: screenNamed("second"),
    });
    expect(markScreenOpened).toHaveBeenLastCalledWith("first");
    await act(async () => router.push("/second"));
    expect(markScreenOpened).toHaveBeenLastCalledWith("second");
    await act(async () => router.back());
    expect(markScreenOpened).toHaveBeenLastCalledWith("first");
});
