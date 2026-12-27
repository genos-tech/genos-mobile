/** The sound of notifications: what is ticked, what a tap keeps and plays, and the row to it. */
import { fireEvent, render, screen } from "@testing-library/react-native";

import { SoundScreen } from "@/features/push/sound-screen";
import { isSoundTry, SOUNDS } from "@/platform/push-sound";

const mockNative = { kept: null as string | null, played: [] as string[] };
// Read when the module under test is loaded, so it reaches `mockNative` only when it is called.
jest.mock("expo", () => {
    const real = jest.requireActual("expo");
    const native = {
        isBuilt: () => true,
        sound: () => mockNative.kept,
        chooseSound: (id: string) => {
            mockNative.kept = id || null;
            return true;
        },
        playSound: (id: string) => mockNative.played.push(id),
    };
    return {
        ...real,
        requireOptionalNativeModule: (name: string) =>
            name === "GenosPush" ? native : real.requireOptionalNativeModule(name),
    };
});
const mockSchedule = jest.fn(async (_request: unknown) => "id");
jest.mock("expo-notifications", () => ({
    scheduleNotificationAsync: (request: unknown) => mockSchedule(request),
}));
const mockPermission = jest.fn(async () => "granted");
jest.mock("@/platform/push", () => ({ phone: { permission: () => mockPermission() } }));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

beforeEach(() => {
    mockNative.kept = null;
    mockNative.played = [];
    mockSchedule.mockClear();
    mockPermission.mockResolvedValue("granted");
});

const ticked = () =>
    screen
        .getAllByRole("radio")
        .filter((row) => row.props.accessibilityState.checked)
        .map((row) => row.props.accessibilityLabel);

test("lists the sounds and iOS's own, with the default ticked and nothing kept", async () => {
    await render(<SoundScreen />);
    expect(screen.getAllByRole("radio")).toHaveLength(SOUNDS.length + 1);
    expect(ticked()).toEqual(["Genos Wood"]);
    expect(mockNative.kept).toBeNull();
});

test("a tap keeps a sound and plays it", async () => {
    await render(<SoundScreen />);
    await fireEvent.press(screen.getByRole("radio", { name: "Genos Wood" }));
    expect(ticked()).toEqual(["Genos Wood"]);
    expect(mockNative.kept).toBe("genos-wood");
    expect(mockNative.played).toEqual(["genos-wood"]);
});

test("iOS's own sound is played by a notification that shows nothing", async () => {
    await render(<SoundScreen />);
    await fireEvent.press(screen.getByRole("radio", { name: "iPhone default" }));
    expect(ticked()).toEqual(["iPhone default"]);
    expect(mockNative.kept).toBe("default");
    expect(mockNative.played).toEqual([]);
    const [request] = mockSchedule.mock.calls[0] as [{ content: { data: unknown } }];
    expect(request).toMatchObject({ content: { sound: "default" }, trigger: null });
    expect(isSoundTry(request.content.data)).toBe(true);
    expect(isSoundTry({ url: "genos://chat/1" })).toBe(false);
});

test("says so when notifications are off", async () => {
    mockPermission.mockResolvedValue("denied");
    await render(<SoundScreen />);
    expect(await screen.findByText("Notifications are off for Genos.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Settings" })).toBeTruthy();
});

test("a kept sound that the app no longer has counts as none", async () => {
    mockNative.kept = "genos-gone";
    await render(<SoundScreen />);
    expect(ticked()).toEqual(["Genos Wood"]);
    expect(mockNative.kept).toBeNull();
});
