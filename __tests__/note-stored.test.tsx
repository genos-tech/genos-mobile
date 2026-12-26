/** The device's copy of a note, drawn by the note's page while it loads (MIP-4015). */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Text } from "react-native";

import { NoteCopyView } from "@/features/notes/note-copy";
import { session, useSessionState } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { keptView } from "@/features/web/kept-view";
import { KeptViewKeeper, WARM_AFTER_MS } from "@/features/web/kept-view-keeper";
import { KeptWebPart, LONGEST_DRAW_MS, SLOW_MS } from "@/features/web/kept-web-part";
import type { StoredNote } from "@shared/kept-web";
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

const body = [{ type: "paragraph", content: [{ type: "text", text: "Milk", styles: {} }] }];
const copy: NoteCopy = { title: "Shopping", body, html: false, at: 1 };

/** What the device and the server say about the note. */
const net = { offline: false, stored: null as StoredNote | null };
const edited = jest.fn();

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
    useLocalSearchParams();
    if (useSessionState().status !== "signed-in") return null;
    return (
        <KeptWebPart
            path="/app/workspace/notes/my/1?lang=en"
            cover={<Text>Taking shape</Text>}
            kept={{
                offline: net.offline,
                render: (cover) => <NoteCopyView copy={copy} {...cover} />,
                stored: async () => net.stored,
                edited,
            }}
            onOpenLink={() => {}}
            onClose={() => {}}
            onBar={() => {}}
            onCopyLink={() => {}}
        />
    );
}

const open = () => renderRouter({ _layout: Layout, index: Note }, { initialUrl: "/" });
const wanted = () => say({ type: "copy-wanted" });
const shown = () => say({ type: "copy-shown" });
const later = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
/** The app's own view of the copy. */
const reading = () => screen.queryByText("Shopping", { includeHiddenElements: true }) !== null;
const waiting = () => screen.queryByText("Taking shape", { includeHiddenElements: true }) !== null;
/** The web page is what the person sees: nothing lies over it. */
const page = () => !reading() && !waiting();
const again = () => act(async () => router.setParams({ again: String(Math.random()) }));
const given = () => web.view()!.told.filter((message) => message.type === "copy");

beforeEach(async () => {
    web.reset();
    Object.assign(net, { offline: false, stored: { title: "Shopping", body } });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
    await session.start(testGrant());
});
afterEach(async () => {
    await act(async () => keptView.reset());
    jest.restoreAllMocks();
});

test("the view is made ready as soon as the first screen is up", () => {
    expect(WARM_AFTER_MS).toBeLessThan(500);
});

test("the page is given the copy when it asks, with its own visit number", async () => {
    await open();
    await wanted();
    expect(given()).toEqual([{ type: "copy", visit: web.visit(), title: "Shopping", body }]);
});

test("nothing is given when there is no copy to draw", async () => {
    net.stored = null;
    await open();
    await wanted();
    expect(given()).toEqual([]);
});

test("a late question of the page before is not answered", async () => {
    await open();
    await say({ type: "copy-wanted", visit: 0 });
    expect(given()).toEqual([]);
});

test("the copy on the page lifts the cover before the note has arrived", async () => {
    await open();
    expect(waiting()).toBe(true);
    await shown();
    expect(page()).toBe(true);
    // The note itself arrives, and nothing changes in the app.
    await say({ type: "ready" });
    await say({ type: "drawn" });
    await later(LONGEST_DRAW_MS);
    expect(page()).toBe(true);
});

test("with the copy on the page a slow note does not swap it for the app's own", async () => {
    await open();
    await shown();
    await later(SLOW_MS);
    expect(page()).toBe(true);
});

test("a page that shows nothing but the copy for too long gives another try", async () => {
    await open();
    await shown();
    await say({ type: "ready" });
    await later(LONGEST_DRAW_MS);
    expect(reading()).toBe(true);
    expect(screen.getByText("Couldn’t open the editor")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();

    // The note came after all: the person says when to change to it.
    await say({ type: "drawn" });
    expect(reading()).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));
    expect(page()).toBe(true);
});

test("a connection that goes while only the copy is up brings the app's own, which says so", async () => {
    await open();
    await shown();
    await say({ type: "ready" });
    net.offline = true;
    await again();
    expect(reading()).toBe(true);
    expect(screen.getByText("Offline. Editing needs a connection")).toBeOnTheScreen();
});

test("without a connection the copy on the page lifts nothing", async () => {
    net.offline = true;
    await open();
    await shown();
    expect(reading()).toBe(true);
});

test("what the person is reading in the app's view is not changed for the page's copy", async () => {
    await open();
    await later(SLOW_MS);
    expect(reading()).toBe(true);
    await shown();
    expect(reading()).toBe(true);
});

test("a note that could not be fetched leaves the app's copy, with another try", async () => {
    await open();
    await shown();
    await say({ type: "ready" });
    await say({ type: "load-failed" });
    expect(reading()).toBe(true);
    expect(screen.getByText("Couldn’t open the editor")).toBeOnTheScreen();
});

test("what the person writes in the page is heard by the screen that shows it", async () => {
    await open();
    await say({ type: "edited" });
    expect(edited).toHaveBeenCalledTimes(1);
});
