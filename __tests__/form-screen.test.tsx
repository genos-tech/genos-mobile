import { render } from "@testing-library/react-native";
import { ScrollView, Text } from "react-native";

import { FormScreen } from "@/components/form-screen";
import { MessageView } from "@/components/message-view";

afterEach(() => jest.restoreAllMocks());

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
