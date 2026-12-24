import { render } from "@testing-library/react-native";
import { router } from "expo-router";
import { Settings } from "react-native";

import { useTestPath } from "@/features/navigation/test-path";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
// The device's preferences have no native side in a test.
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));

function Probe() {
    useTestPath(true);
    return null;
}

const open = async (path: string, check: string | undefined) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = check;
    jest.mocked(Settings.get).mockReturnValue(path);
    await render(<Probe />);
    jest.advanceTimersByTime(2000);
};

beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(router.push).mockClear();
});
afterEach(() => {
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
    jest.useRealTimers();
});

test("the simulator build opens the screen it was asked for", async () => {
    await open("/capture", "1");
    expect(router.push).toHaveBeenCalledWith("/capture");
});

test.each([
    ["/capture", undefined],
    ["/somewhere-else", "1"],
])("nothing opens for %s with the check %s", async (path, check) => {
    await open(path, check);
    expect(router.push).not.toHaveBeenCalled();
});
