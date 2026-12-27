import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createRef } from "react";
import { I18nManager } from "react-native";

import { RichField, type RichHandle } from "@/features/chat/rich-field";

jest.mock("@/features/emoji/use-emoji", () => ({ usePictureOnDevice: () => () => null }));

const nothing = () => {};

async function show(draft = "") {
    const field = createRef<RichHandle>();
    await render(
        <RichField
            ref={field}
            draft={draft}
            people={[]}
            pictures={[]}
            placeholder="Type a message..."
            label="Message"
            onText={nothing}
            onDraft={nothing}
            onNaming={nothing}
            onFormats={nothing}
            onFocus={nothing}
            onBlur={nothing}
        />
    );
    return field;
}

const box = () => screen.getByLabelText("Message");
/** The hint the app draws itself. */
const drawn = () => screen.queryByText("Type a message...", { includeHiddenElements: true });

afterEach(() => jest.restoreAllMocks());

test("left to right, the field shows its own hint", async () => {
    await show();
    expect(box().props.placeholder).toBe("Type a message...");
    expect(drawn()).toBeNull();
});

test("right to left, the app draws the hint, over an empty field only", async () => {
    jest.replaceProperty(I18nManager, "isRTL", true);
    const field = await show();
    // The library's would stand beside the field.
    expect(box().props.placeholder).toBe("");
    expect(drawn()).not.toBeNull();
    await fireEvent.changeText(box(), "Hi");
    expect(drawn()).toBeNull();
    await fireEvent.changeText(box(), "");
    expect(drawn()).not.toBeNull();
    // A draft that is put in, and taken out after sending.
    await act(async () => field.current?.write("Later"));
    expect(drawn()).toBeNull();
    await act(async () => field.current?.write(""));
    expect(drawn()).not.toBeNull();
});

test("right to left, a kept draft has no hint over it", async () => {
    jest.replaceProperty(I18nManager, "isRTL", true);
    await show("Kept");
    expect(drawn()).toBeNull();
});
