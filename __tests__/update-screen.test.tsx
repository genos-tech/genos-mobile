/** The whole app, with a server that no longer takes this version. */
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { AppState, Linking } from "react-native";

import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { update } from "@/features/update/update";

const mockServer = jest.fn<Promise<{ status: number; body: unknown }>, [string, object]>();
const mockStartData = jest.fn(async (_account: unknown) => null);

jest.mock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { version: "0.1.0" } },
}));
jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: null },
}));
jest.mock("@/platform/http", () => ({
    send: async (url: string, init: object) => {
        const { status, body } = await mockServer(url, init);
        return { status, json: async () => body };
    },
}));
jest.mock("@/platform/store-page", () => {
    const { Linking } = jest.requireActual("react-native");
    const page = "https://apps.apple.com/app/id1";
    return { storePage: page, openStore: () => Linking.openURL(page) };
});
jest.mock("@/features/data/data", () => {
    const starting = { status: "starting" };
    return {
        startData: (account: unknown) => mockStartData(account),
        pauseData: async () => {},
        useDataState: () => starting,
    };
});
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const list = (minimum?: string) => ({
    status: 200,
    body: minimum ? { iphone: { minimum } } : {},
});
const TITLE = "Update Genos";
const button = (name: string) => screen.getByRole("button", { name });

let changeState: (state: string) => void;
beforeEach(async () => {
    mockServer.mockReset().mockResolvedValue(list());
    await update.check();
    await session.signOut();
    mockServer.mockClear();
    mockStartData.mockClear();
    const handlers: ((state: never) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, handler) => {
        handlers.push(handler);
        return { remove: () => {} } as never;
    });
    changeState = (state) => handlers.forEach((handler) => handler(state as never));
});
afterEach(() => jest.restoreAllMocks());

const open = () => renderRouter("./src/app", { initialUrl: "/" });

test("asks for the list without the session", async () => {
    await session.start(testGrant());
    await open();
    await waitFor(() => expect(mockServer).toHaveBeenCalled());
    expect(mockServer.mock.calls).toEqual([
        ["https://api.example.test/api/v2/app/versions/", { method: "GET", headers: {} }],
    ]);
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
});

test.each([
    ["signed in", true],
    ["signed out", false],
])("a version that is too old has this screen only, %s", async (_, signedIn) => {
    if (signedIn) await session.start(testGrant());
    mockServer.mockResolvedValue(list("9.0.0"));
    await open();
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
    expect(screen).toHavePathname("/update");
    expect(screen.queryByText("Sign in to Genos")).toBeNull();
});

test.each([
    ["no answer", () => Promise.reject(new Error("offline"))],
    ["not there", async () => ({ status: 404, body: { iphone: { minimum: "9.0.0" } } })],
    ["another shape", async () => ({ status: 200, body: "hello" })],
    ["an answer that never comes", () => new Promise<never>(() => {})],
])("the app opens as usual: %s", async (name, answer) => {
    // Its own check would wait for ever, and the next test with it.
    if (name.includes("never")) jest.spyOn(update, "check").mockImplementation(answer as never);
    mockServer.mockImplementation(answer as never);
    await open();
    expect(await screen.findByText("Sign in to Genos")).toBeOnTheScreen();
    expect(screen.queryByText(TITLE)).toBeNull();
});

test("the button opens the store, and says when it could not", async () => {
    mockServer.mockResolvedValue(list("9.0.0"));
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await open();
    await screen.findByText(TITLE);
    await fireEvent.press(screen.getByRole("link", { name: "Update" }));
    expect(openURL).toHaveBeenCalledWith("https://apps.apple.com/app/id1");
    openURL.mockRejectedValue(new Error("no"));
    await fireEvent.press(screen.getByRole("link", { name: "Update" }));
    expect(await screen.findByText(/could not be opened/)).toBeOnTheScreen();
});

test("Check again says what came of it, and gives the app back", async () => {
    await session.start(testGrant());
    mockServer.mockResolvedValue(list("9.0.0"));
    await open();
    await screen.findByText(TITLE);

    await fireEvent.press(button("Check again"));
    expect(await screen.findByText("This version is still too old.")).toBeOnTheScreen();

    mockServer.mockRejectedValue(new Error("offline"));
    await fireEvent.press(button("Check again"));
    expect(await screen.findByText(/didn’t answer/)).toBeOnTheScreen();

    mockServer.mockResolvedValue(list("0.0.1"));
    await fireEvent.press(button("Check again"));
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    expect(mockStartData).toHaveBeenCalled();
});

test("asks again when the person comes back to the app, not after a look elsewhere", async () => {
    await open();
    await screen.findByText("Sign in to Genos");
    expect(mockServer).toHaveBeenCalledTimes(1);
    await act(async () => {
        changeState("inactive");
        changeState("active");
    });
    expect(mockServer).toHaveBeenCalledTimes(1);
    mockServer.mockResolvedValue(list("9.0.0"));
    await act(async () => {
        changeState("background");
        changeState("active");
    });
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
});

test("asks again by itself after no answer", async () => {
    jest.useFakeTimers();
    try {
        mockServer.mockRejectedValue(new Error("offline"));
        await open();
        await act(async () => jest.advanceTimersByTimeAsync(1_000));
        expect(mockServer).toHaveBeenCalledTimes(1);
        mockServer.mockResolvedValue(list("9.0.0"));
        await act(async () => jest.advanceTimersByTimeAsync(60_000));
        expect(screen.getByText(TITLE)).toBeOnTheScreen();
        // Answered: nothing more is asked while the app stays open.
        await act(async () => jest.advanceTimersByTimeAsync(300_000));
        expect(mockServer).toHaveBeenCalledTimes(2);
    } finally {
        jest.useRealTimers();
    }
});
