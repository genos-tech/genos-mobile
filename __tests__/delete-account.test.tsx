import { act, render } from "@testing-library/react-native";
import { Linking } from "react-native";

import { DeleteAccountScreen } from "@/features/session/delete-account-screen";

const mockRouter = { back: jest.fn() };
jest.mock("expo-router", () => ({
    Color: {},
    useRouter: () => mockRouter,
    Stack: { Toolbar: Object.assign(() => null, { Button: () => null }) },
}));
type Props = {
    source: { path: string };
    onClose: () => void;
    onOpenLink: (url: string) => void;
};
let mockPart: Props;
jest.mock("@/platform/web-part", () => ({
    WebPart: (props: Props) => {
        mockPart = props;
        return null;
    },
}));

test("the web's account page opens, closes, and its links go to the browser", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(<DeleteAccountScreen />);
    expect(mockPart.source.path).toBe("/app/workspace/account?lang=en");
    await act(async () => mockPart.onOpenLink("https://genosai.dev/privacy"));
    expect(open).toHaveBeenLastCalledWith("https://genosai.dev/privacy");
    await act(async () => mockPart.onOpenLink("javascript:alert(1)"));
    expect(open).toHaveBeenCalledTimes(1);
    await act(async () => mockPart.onClose());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});
