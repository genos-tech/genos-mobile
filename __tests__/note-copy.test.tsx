/** The device's copy of a note, on the screen until the editor of the web app can take over. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { NoteCopyView } from "@/features/notes/note-copy";
import { session, useSessionState } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { keptView } from "@/features/web/kept-view";
import { KeptViewKeeper, LONGEST_PAGE_MS } from "@/features/web/kept-view-keeper";
import { KeptWebPart, LONGEST_DRAW_MS } from "@/features/web/kept-web-part";
import type { NoteCopy } from "@shared/kept-notes";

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

const text = (value: string) => [{ type: "text", text: value, styles: {} }];
const copy: NoteCopy = {
    title: "Demo script",
    body: [
        { type: "heading", props: { level: 2 }, content: text("Goal") },
        { type: "checkListItem", props: { checked: true }, content: text("Print two tickets") },
    ],
    html: false,
    at: 1,
};

const net = { offline: false };

function Layout() {
    const state = useSessionState();
    return (
        <>
            {state.status === "signed-in" ? <KeptViewKeeper /> : null}
            <Stack />
        </>
    );
}

function Note() {
    // A change of the address draws the screen anew.
    useLocalSearchParams();
    if (useSessionState().status !== "signed-in") return null;
    return (
        <KeptWebPart
            path="/app/workspace/notes/my/1?lang=en"
            cover={null}
            kept={{
                offline: net.offline,
                render: (cover) => <NoteCopyView copy={copy} {...cover} />,
            }}
            onOpenLink={() => {}}
            onClose={() => {}}
            onBar={() => {}}
            onCopyLink={() => {}}
        />
    );
}

const open = () => renderRouter({ _layout: Layout, index: Note }, { initialUrl: "/" });
const ready = () => say({ type: "ready" });
const drawn = () => say({ type: "drawn" });
const later = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const reading = () => screen.queryByText("Demo script", { includeHiddenElements: true }) !== null;

beforeEach(async () => {
    web.reset();
    net.offline = false;
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
    await session.start(testGrant());
});
afterEach(async () => {
    await act(async () => keptView.reset());
    jest.restoreAllMocks();
});

test("the copy is read at once, and stays until the editor has the text", async () => {
    await open();
    expect(screen.getByText("Demo script")).toBeOnTheScreen();
    expect(screen.getByText("Goal")).toBeOnTheScreen();
    expect(screen.getByText("Print two tickets")).toBeOnTheScreen();
    expect(screen.getByLabelText("Opening the editor")).toBeOnTheScreen();

    await ready();
    // The page is there; its text is not yet.
    expect(reading()).toBe(true);
    await drawn();
    expect(reading()).toBe(false);
});

test("a page that never says it has the text is shown all the same after a while", async () => {
    await open();
    await ready();
    await later(LONGEST_DRAW_MS - 1);
    expect(reading()).toBe(true);
    await later(1);
    expect(reading()).toBe(false);
});

test("without a connection the copy stays, and says that editing needs one", async () => {
    net.offline = true;
    await open();
    expect(screen.getByText("Offline. Editing needs a connection")).toBeOnTheScreen();
    await ready();
    await later(LONGEST_DRAW_MS * 2);
    expect(reading()).toBe(true);
});

test("a person who has scrolled keeps their place until they ask for the editor", async () => {
    await open();
    await fireEvent.scroll(screen.getByText("Goal"), {
        nativeEvent: { contentOffset: { x: 0, y: 120 } },
    });
    await ready();
    await drawn();
    expect(reading()).toBe(true);

    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    expect(reading()).toBe(false);
});

test("an editor that cannot be loaded leaves the copy, with another try", async () => {
    await open();
    await later(LONGEST_PAGE_MS);
    expect(reading()).toBe(true);
    expect(screen.getByText("Couldn’t open the editor")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText("Couldn’t open the editor")).toBeNull();
    await ready();
    await drawn();
    expect(reading()).toBe(false);
});

test("a copy that was taken away does not come back when the connection goes", async () => {
    await open();
    await ready();
    await later(LONGEST_DRAW_MS);
    expect(reading()).toBe(false);

    net.offline = true;
    await act(async () => router.setParams({ again: "1" }));
    expect(reading()).toBe(false);
});

test("a heading stops growing before it fills a phone set to large text", async () => {
    await open();
    // Level 2: 32 points, up to 64.
    expect(screen.getByText("Goal")).toHaveProp("maxFontSizeMultiplier", 2);
    // Body text follows the phone all the way.
    expect(screen.getByText("Print two tickets").props.maxFontSizeMultiplier).toBeUndefined();
});
