import { act, renderHook } from "@testing-library/react-native";
import { Settings } from "react-native";

import { useTestSearch } from "@/features/search/test-search";
import { useTestPress } from "@/platform/test-press";

jest.mock("@/platform/test-press", () => ({ useTestPress: jest.fn() }));
// The device's preferences have no native side in a test.
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** The field of the system, which the job asks for the keyboard. */
const setup = async (asked: Record<string, unknown> = {}) => {
    jest.mocked(Settings.get).mockImplementation(
        (key: string) => ({ genosTestQuery: "hours", ...asked })[key]
    );
    const field = { current: { focus: jest.fn(), setText: jest.fn() } };
    const onType = jest.fn();
    const { result } = await renderHook(() => useTestSearch("search", field, onType));
    const [, press, still] = jest.mocked(useTestPress).mock.lastCall!;
    return { ...field.current, onType, press: press!, still: still!, tell: result.current };
};
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

test("no words before the field has the keyboard, which is asked for until it comes", async () => {
    const { focus, setText, onType, press, still, tell } = await setup();
    void press();
    // The screen still slides in: the system does nothing.
    await wait(1200);
    expect(focus).toHaveBeenCalledTimes(3);
    expect(onType).not.toHaveBeenCalled();
    expect(still()).toBe(false);
    tell(true);
    await wait(0);
    expect(setText).toHaveBeenCalledWith("hours");
    expect(onType).toHaveBeenCalledWith("hours");
    expect(still()).toBe(true);
    await wait(5000);
    expect(focus).toHaveBeenCalledTimes(3);
    expect(onType).toHaveBeenCalledTimes(1);
});

test("typed a second later, and a field that lost the keyboard is not there any more", async () => {
    const { onType, press, still, tell } = await setup({ genosTestTypeLater: 1 });
    void press();
    tell(true);
    await wait(900);
    expect(onType).not.toHaveBeenCalled();
    await wait(200);
    expect(onType).toHaveBeenCalledWith("hours");
    tell(false);
    expect(still()).toBe(false);
});
