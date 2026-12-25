import { render } from "@testing-library/react-native";
import * as mockReact from "react";
import { Settings } from "react-native";

// The device's preferences have no native side in a test.
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));

type Module = typeof import("@/platform/test-press");

/** What the build and the job ask for; gives back how often the button was pressed. */
const ask = async (
    check: string | undefined,
    name: string,
    there = true,
    { press = jest.fn(), still }: { press?: jest.Mock; still?: () => boolean } = {}
) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = check;
    jest.mocked(Settings.get).mockImplementation((key: string) =>
        key === "genosTestPress" || key === "genosExpectedScreen" ? name : undefined
    );
    let hook!: Module["useTestPress"];
    // Each app start presses once, so each test needs its own start.
    jest.isolateModules(() => {
        jest.doMock("react", () => mockReact);
        jest.doMock("react-native", () => ({ Settings }));
        hook = jest.requireActual<Module>("@/platform/test-press").useTestPress;
    });
    function Probe({ on }: { on: boolean }) {
        hook("message-menu", on ? press : null, still);
        return null;
    }
    const view = await render(<Probe on={there} />);
    return { press, show: () => view.rerender(<Probe on />) };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
    jest.useRealTimers();
    jest.mocked(Settings.set).mockClear();
});

test("the button the job asked for is pressed once, and then its picture can be taken", async () => {
    const { press } = await ask("1", "message-menu");
    jest.advanceTimersByTime(1500);
    expect(press).toHaveBeenCalledTimes(1);
    expect(Settings.set).not.toHaveBeenCalled();
    jest.advanceTimersByTime(20_000);
    expect(press).toHaveBeenCalledTimes(1);
    expect(Settings.set).toHaveBeenCalledWith({ genosOpenedScreen: "message-menu" });
});

test("it waits until the button is there", async () => {
    const { press, show } = await ask("1", "message-menu", false);
    jest.advanceTimersByTime(20_000);
    expect(press).not.toHaveBeenCalled();
    await show();
    jest.advanceTimersByTime(1500);
    expect(press).toHaveBeenCalledTimes(1);
});

test.each([
    [undefined, "message-menu"],
    ["1", "write"],
])("nothing is pressed with the check %s and the button %s", async (check, name) => {
    const { press } = await ask(check, name);
    jest.advanceTimersByTime(20_000);
    expect(press).not.toHaveBeenCalled();
});

test("a press that takes a while is waited for, before the picture", async () => {
    let done = () => {};
    const press = jest.fn(() => new Promise<void>((resolve) => (done = resolve)));
    await ask("1", "message-menu", true, { press });
    await jest.advanceTimersByTimeAsync(20_000);
    expect(press).toHaveBeenCalledTimes(1);
    expect(Settings.set).not.toHaveBeenCalled();
    done();
    await jest.advanceTimersByTimeAsync(1500);
    expect(Settings.set).toHaveBeenCalledWith({ genosOpenedScreen: "message-menu" });
});

test("what is not there any more when the picture is due does not count", async () => {
    await ask("1", "message-menu", true, { still: () => false });
    jest.advanceTimersByTime(60_000);
    expect(Settings.set).not.toHaveBeenCalled();
});

test("what a slow simulator opens late counts too", async () => {
    let open = false;
    await ask("1", "message-menu", true, { still: () => open });
    jest.advanceTimersByTime(8000);
    expect(Settings.set).not.toHaveBeenCalled();
    open = true;
    jest.advanceTimersByTime(500);
    expect(Settings.set).toHaveBeenCalledWith({ genosOpenedScreen: "message-menu" });
});
