/** Why something failed is brought into sight, where the form is scrolled away from it. */
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Keyboard, Text } from "react-native";

import { FormScreen, InSight } from "@/components/form-screen";
import { spacing } from "@/theme";

/** Where the message stands in the window, and how tall it is. */
const mockPlace = { y: 0, height: 100 };
const mockScrollTo = jest.fn();

jest.mock("react-native/Libraries/Components/View/View", () => {
    const { createElement, useImperativeHandle } = jest.requireActual("react");
    return {
        __esModule: true,
        default: function View({ ref, ...props }: { ref?: unknown }) {
            useImperativeHandle(ref, () => ({
                measureInWindow: (done: (...at: number[]) => void) =>
                    done(0, mockPlace.y, 390, mockPlace.height),
            }));
            return createElement("View", props);
        },
    };
});
jest.mock("react-native-keyboard-controller", () => {
    const { createElement, useImperativeHandle } = jest.requireActual("react");
    return {
        KeyboardAwareScrollView: ({ ref, ...props }: { ref?: unknown }) => {
            useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo, measure: () => {} }));
            return createElement("View", props);
        },
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 50, bottom: 30, left: 0, right: 0 }),
}));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
    __esModule: true,
    default: () => ({ width: 390, height: 800, scale: 3, fontScale: 1 }),
}));

beforeEach(() => jest.clearAllMocks());

/** The message is 400 down in the form, and at `y` of the window. */
async function appears(y: number, height = 100) {
    Object.assign(mockPlace, { y, height });
    await render(
        <FormScreen>
            <InSight>
                <Text>It did not work</Text>
            </InSight>
        </FormScreen>
    );
    const at = { nativeEvent: { layout: { x: 0, y: 400, width: 358, height } } };
    await fireEvent(screen.getByTestId("in-sight"), "layout", at);
    return at;
}
const scrolledTo = () => mockScrollTo.mock.calls.map(([to]) => to.y);

test("one in sight stays where it is", async () => {
    await appears(300);
    expect(mockScrollTo).not.toHaveBeenCalled();
});

test("one over the top of the screen is brought to the top", async () => {
    await appears(-200);
    expect(scrolledTo()).toEqual([400 - 50 - spacing.md]);
});

test("one under the screen comes up just far enough", async () => {
    await appears(900);
    // Its end over the home bar.
    expect(scrolledTo()).toEqual([400 + 100 + spacing.md - (800 - 30)]);
});

test("the keyboard takes room from the screen", async () => {
    jest.spyOn(Keyboard, "metrics").mockReturnValue({
        screenX: 0,
        screenY: 464,
        width: 390,
        height: 336,
    });
    await appears(600);
    expect(scrolledTo()).toEqual([400 + 100 + spacing.md - (800 - 336)]);
});

test("one taller than the screen is read from its beginning, and it is brought once", async () => {
    const at = await appears(900, 900);
    await fireEvent(screen.getByTestId("in-sight"), "layout", at);
    expect(scrolledTo()).toEqual([400 - 50 - spacing.md]);
});
