/** A board, the dashboard and the settings show as they last opened while they load (MIP-3847). */
import { router, Stack } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { AppState, Text } from "react-native";

import { FELT_MS, READ_MS } from "@/features/web/page-picture";
import { session, useSessionState } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { keptView } from "@/features/web/kept-view";
import {
    KeptViewKeeper,
    LONGEST_PICTURING_MS,
    PICTURE_AFTER_MS,
} from "@/features/web/kept-view-keeper";
import { LONGEST_PICTURE_MS } from "@/features/web/kept-web-part";
import { BoardScreen, SettingsScreen } from "@/features/web/web-screens";
import { takePagePicture } from "@/platform/page-picture";
import { createPagePictures, type PagePicture } from "@shared/page-pictures";

import { say, web } from "./helpers/kept-web";

jest.mock("react-native-webview", () => jest.requireActual("./helpers/kept-web").webViewMock);
jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});
jest.mock("@/features/files/use-files", () => ({ useOpenFile: () => jest.fn() }));
jest.mock("@/platform/page-picture", () => ({ takePagePicture: jest.fn(async () => null) }));
const mockData: { state: object } = { state: { status: "opening" } };
jest.mock("@/features/data/data", () => ({ useDataState: () => mockData.state }));

const take = jest.mocked(takePagePicture);
/** What is on the device. */
const device = new Map<string, { at: number; value: unknown }>();
const pictures = createPagePictures({
    store: {
        taskPage: async (key) => device.get(key) ?? null,
        putTaskPage: async (key, at, value) => void device.set(key, { at, value }),
        removeTaskPage: async (key) => void device.delete(key),
    },
});

function Layout() {
    const state = useSessionState();
    return (
        <>
            {state.status === "signed-in" ? <KeptViewKeeper /> : null}
            <Stack />
        </>
    );
}
const routes = {
    _layout: Layout,
    index: () => <Text>Home</Text>,
    "project/[id]/board": BoardScreen,
    settings: SettingsScreen,
};
const BOARD = "/project/1/board";
/** `web.page()` of the board, as the app asks for it. */
let board = "";
const open = (initialUrl: string) => renderRouter(routes, { initialUrl });
const later = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

const hidden = { includeHiddenElements: true };
const pictured = () => screen.queryByTestId("page-picture", hidden) !== null;
const outline = () => screen.queryByTestId("loading-board", hidden) !== null;
const light = () => screen.queryByTestId("light", hidden) !== null;
const page = () => !pictured() && !outline();

/** 750 points wide is the window of the tests. */
const image = (more: Partial<PagePicture> = {}): PagePicture => ({
    png: "T0xE",
    width: 750,
    height: 1200,
    look: "light:2",
    title: "Launch board",
    ...more,
});
const taken = (png: string) => ({ png, width: 750, height: 1200, stands: "top" });
/** The board from the start page, drawn and pictured. */
const boardPictured = async () => {
    await open("/");
    await act(async () => router.push(BOARD));
    await say({ type: "ready" });
    await say({ type: "drawn" });
    take.mockResolvedValue(taken("Rmlyc3Q="));
    await later(PICTURE_AFTER_MS[0]!);
};
/** What the system says as the screen in front starts to go, or stays after all. */
const transition = (goes: boolean) =>
    act(async () => {
        const event = goes ? "onWillDisappear" : "onWillAppear";
        const all = screen.container.queryAll((one) => typeof one.props[event] === "function");
        all.at(-1)!.props[event]({ nativeEvent: {} });
    });
const keptNow = async () => (await pictures.read(board))?.png;

beforeEach(async () => {
    web.reset();
    device.clear();
    mockData.state = { status: "ready", data: { pagePictures: pictures } };
    take.mockReset();
    take.mockResolvedValue(null);
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
    await session.start(testGrant());
    const state = session.state;
    const teamId = state.status === "signed-in" ? state.account.teamId : "";
    board = `/app/workspace/tasks/project/1?team=${teamId}&lang=en&bar=1&view=board`;
});
afterEach(async () => {
    await act(async () => keptView.reset());
    jest.restoreAllMocks();
});

test("the picture is there before the page has said anything, and goes when the page is drawn", async () => {
    await pictures.keep(board, image());
    await open(BOARD);
    expect(pictured()).toBe(true);
    expect(screen.getByTestId("page-picture-image", hidden).props.source.uri).toBe(
        "data:image/png;base64,T0xE"
    );
    // The page is there, and its cards are still on their way.
    await say({ type: "ready" });
    expect(pictured()).toBe(true);
    await say({ type: "drawn" });
    expect(page()).toBe(true);
});

test("a wait that is felt shows the light of all loading, a short one shows nothing", async () => {
    await pictures.keep(board, image());
    await open(BOARD);
    await later(FELT_MS - 100);
    expect(light()).toBe(false);
    await later(100);
    expect(light()).toBe(true);
});

test("without a picture the outline shows, and the page as soon as it is ready", async () => {
    await open(BOARD);
    expect(outline()).toBe(true);
    await say({ type: "ready" });
    expect(page()).toBe(true);
});

test("while the device has not answered nothing flashes, and then the outline comes", async () => {
    mockData.state = { status: "opening" };
    await open(BOARD);
    expect(outline()).toBe(false);
    await later(READ_MS);
    expect(outline()).toBe(true);
});

test.each([
    ["in the other appearance", { look: "dark:2" }],
    ["at another text size", { look: "light:1" }],
    ["on a wider screen", { width: 1024 }],
])("a picture taken %s is not shown", async (_, other) => {
    await pictures.keep(board, image(other));
    await open(BOARD);
    expect(pictured()).toBe(false);
    expect(outline()).toBe(true);
});

test("a page that has nothing left to draw is shown soon, and its picture is thrown away", async () => {
    await pictures.keep(board, image());
    await open(BOARD);
    await say({ type: "ready" });
    await later(LONGEST_PICTURE_MS);
    expect(page()).toBe(true);
    expect(await keptNow()).toBeUndefined();
});

test("a page that could not be fetched says so itself", async () => {
    await pictures.keep(board, image());
    await open(BOARD);
    await say({ type: "ready" });
    await say({ type: "load-failed" });
    expect(page()).toBe(true);
});

test("the page is pictured once it is drawn, and tried again when it does not stand yet", async () => {
    await open(BOARD);
    await say({ type: "ready" });
    await say({ type: "drawn" });
    expect(take).not.toHaveBeenCalled();
    await later(PICTURE_AFTER_MS[0]!);
    expect(take).toHaveBeenCalledTimes(1);
    expect(take).toHaveBeenLastCalledWith(expect.anything(), web.visit(), null);
    expect(await keptNow()).toBeUndefined();
    take.mockResolvedValue(taken("TkVX"));
    await later(PICTURE_AFTER_MS[1]!);
    expect(await keptNow()).toBe("TkVX");
    await later(60_000);
    expect(take).toHaveBeenCalledTimes(2);
});

test("a page that did not show its content is never pictured", async () => {
    await open(BOARD);
    await say({ type: "ready" });
    await later(60_000);
    await act(async () => router.replace("/"));
    expect(take).not.toHaveBeenCalled();
});

test("as the person leaves, what they changed is pictured before the view goes on", async () => {
    await open("/");
    await act(async () => router.push(BOARD));
    await say({ type: "bar", title: "Launch", buttons: [], menu: [] });
    await say({ type: "ready" });
    await say({ type: "drawn" });
    take.mockResolvedValue(taken("Rmlyc3Q="));
    await later(PICTURE_AFTER_MS[0]!);
    const visit = web.visit();

    let done = (_: ReturnType<typeof taken>) => {};
    take.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await act(async () => router.back());
    expect(take).toHaveBeenLastCalledWith(expect.anything(), visit, "top");
    // The board is still in the view, so that it can be pictured.
    expect(web.page()).toContain(board);
    await act(async () => done(taken("TGFzdA==")));
    expect(web.page()).toContain("/app/idle");
    expect(await pictures.read(board)).toMatchObject({ png: "TGFzdA==", title: "Launch" });
});

test("a way back is pictured as it begins, while the page is in its place, and only then", async () => {
    await boardPictured();
    const calls = take.mock.calls.length;
    take.mockResolvedValue(taken("TGFzdA=="));
    await transition(true);
    expect(await keptNow()).toBe("TGFzdA==");
    await act(async () => router.back());
    expect(take).toHaveBeenCalledTimes(calls + 1);
    expect(web.page()).toContain("/app/idle");
});

test("after a swipe back that was let go, the next one is pictured too", async () => {
    await boardPictured();
    const calls = take.mock.calls.length;
    await transition(true);
    await transition(false);
    await transition(true);
    expect(take).toHaveBeenCalledTimes(calls + 2);
});

test("a picture of the view where it waits, which is larger, replaces none", async () => {
    await boardPictured();
    take.mockResolvedValue({ ...taken("TGFzdA=="), height: 1334 });
    await act(async () => router.back());
    expect(await keptNow()).toBe("Rmlyc3Q=");
});

test("a picture that does not come holds the view for a moment only, and no other screen", async () => {
    await open("/");
    const drawn = async () => {
        await act(async () => router.push(BOARD));
        await say({ type: "ready" });
        await say({ type: "drawn" });
        take.mockResolvedValue(taken("Rmlyc3Q="));
        await later(PICTURE_AFTER_MS[0]!);
        take.mockReturnValue(new Promise(() => {}));
    };
    await drawn();
    await act(async () => router.back());
    expect(web.page()).toContain(board);
    await later(LONGEST_PICTURING_MS);
    expect(web.page()).toContain("/app/idle");

    await drawn();
    await act(async () => router.push("/settings"));
    expect(web.page()).toContain("/app/workspace/settings");
});

test("an app that is being left pictures the page: a full close comes after that", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    await open(BOARD);
    await say({ type: "ready" });
    await say({ type: "drawn" });
    take.mockResolvedValue(taken("Rmlyc3Q="));
    await later(PICTURE_AFTER_MS[0]!);
    take.mockResolvedValue(taken("TGFzdA=="));
    const heard = listen.mock.calls.filter(([event]) => event === "change");
    await act(async () => heard.forEach(([, change]) => change("inactive")));
    expect(await keptNow()).toBe("TGFzdA==");
});

test("the settings are pictured only as they open: a key shown once is in no picture", async () => {
    await open("/");
    await act(async () => router.push("/settings"));
    await say({ type: "ready" });
    await say({ type: "drawn" });
    take.mockResolvedValue(taken("Rmlyc3Q="));
    await later(PICTURE_AFTER_MS[0]!);
    expect(take).toHaveBeenCalledTimes(1);
    await act(async () => router.back());
    expect(take).toHaveBeenCalledTimes(1);
});
