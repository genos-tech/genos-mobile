import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { AndroidSheet } from "@/components/android-sheet";
import { ask } from "@/platform/android-sheet";

jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

test("a list of choices runs what was chosen and closes", async () => {
    const run = jest.fn();
    await render(<AndroidSheet />);
    await act(() =>
        ask({
            kind: "list",
            title: "Status",
            cancel: "Cancel",
            items: [{ title: "Closed", run, checked: true }],
        })
    );
    await fireEvent.press(screen.getByText("✓  Closed"));
    expect(run).toHaveBeenCalled();
    expect(screen.queryByText("Status")).toBeNull();
});

test("a line of text is kept with what was typed", async () => {
    const done = jest.fn();
    await render(<AndroidSheet />);
    await act(() =>
        ask({ kind: "line", title: "Name", value: "Old", save: "Save", cancel: "Cancel", done })
    );
    await fireEvent.changeText(screen.getByDisplayValue("Old"), "New");
    await fireEvent.press(screen.getByText("Save"));
    expect(done).toHaveBeenCalledWith("New");
});
