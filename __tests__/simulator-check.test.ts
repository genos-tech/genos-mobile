import { markScreenOpened } from "@/platform/simulator-check";

const mockSettings = { get: jest.fn(), set: jest.fn() };
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: mockSettings,
}));

afterEach(() => {
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
    jest.clearAllMocks();
});

test("records only the screen the simulator job waits for", () => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = "1";
    mockSettings.get.mockReturnValue("chats");
    markScreenOpened("sign-in");
    expect(mockSettings.set).not.toHaveBeenCalled();
    markScreenOpened("chats");
    expect(mockSettings.set).toHaveBeenCalledWith({ genosOpenedScreen: "chats" });
});

test("records nothing in a build without the check", () => {
    mockSettings.get.mockReturnValue("chats");
    markScreenOpened("chats");
    expect(mockSettings.set).not.toHaveBeenCalled();
});
