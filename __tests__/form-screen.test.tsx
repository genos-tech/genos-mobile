import { render } from "@testing-library/react-native";
import { ScrollView, Text } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { FormScreen } from "@/components/form-screen";
import { MessageView } from "@/components/message-view";

jest.mock("react-native-keyboard-controller", () => {
    const { createElement } = jest.requireActual("react");
    const { ScrollView } = jest.requireActual("react-native");
    return {
        KeyboardAwareScrollView: jest.fn((props: object) => createElement(ScrollView, props)),
    };
});

afterEach(() => jest.restoreAllMocks());

test("a form gives the keyboard its room without jumping under the bar", async () => {
    await render(
        <FormScreen>
            <Text>Words</Text>
        </FormScreen>
    );
    const [props] = jest.mocked(KeyboardAwareScrollView).mock.lastCall!;
    expect(props.bottomOffset).toBeGreaterThan(0);
    expect(props).not.toHaveProperty("automaticallyAdjustKeyboardInsets");
});

test.each([
    ["a form", FormScreen],
    ["a message", MessageView],
])(
    "%s tells that it is on screen without a layout event, which can get lost",
    async (_, Screen) => {
        jest.spyOn(ScrollView.prototype as never, "measure" as never).mockImplementation(((
            done: (...place: number[]) => void
        ) => done(0, 0, 390, 700, 0, 0)) as never);
        const onLayout = jest.fn();
        await render(
            <Screen title="" onLayout={onLayout}>
                <Text>Words</Text>
            </Screen>
        );
        expect(onLayout).toHaveBeenCalled();
    }
);
