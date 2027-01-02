/** What a note's screen shows while the editor of the web app is on its way, or cannot come. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Text } from "react-native";

import { NoteCopyView } from "@/features/notes/note-copy";
import { session, useSessionState } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { keptView } from "@/features/web/kept-view";
import { KeptViewKeeper, LONGEST_PAGE_MS } from "@/features/web/kept-view-keeper";
import { KeptWebPart, LONGEST_DRAW_MS, SLOW_MS } from "@/features/web/kept-web-part";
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

/** What the device and the server say about the note. */
const net = { offline: false, copy: true, gone: false };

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
            cover={<Text>Taking shape</Text>}
            kept={
                net.gone
                    ? undefined
                    : {
                          offline: net.offline,
                          render: net.copy
                              ? (cover) => <NoteCopyView copy={copy} {...cover} />
                              : undefined,
                      }
            }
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
const waiting = () => screen.queryByText("Taking shape", { includeHiddenElements: true }) !== null;
/** The editor's page is what the person sees: nothing lies over it. */
const editor = () => !reading() && !waiting();
const again = () => act(async () => router.setParams({ again: String(Math.random()) }));
const edit = () => screen.queryByRole("button", { name: "Edit" });

beforeEach(async () => {
    web.reset();
    Object.assign(net, { offline: false, copy: true, gone: false });
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
    await session.start(testGrant());
});
afterEach(async () => {
    await act(async () => keptView.reset());
    jest.restoreAllMocks();
});

test("with a connection: the animation until the note is drawn, and never the copy", async () => {
    await open();
    expect(waiting()).toBe(true);
    expect(reading()).toBe(false);

    await ready();
    // The page is there; its text is not yet.
    await later(SLOW_MS - 1);
    expect(waiting()).toBe(true);
    expect(reading()).toBe(false);

    await drawn();
    expect(editor()).toBe(true);
    await later(LONGEST_DRAW_MS);
    expect(editor()).toBe(true);
});

test("very slow: the copy comes, and stays until the person taps to edit", async () => {
    await open();
    await ready();
    await later(SLOW_MS);
    expect(reading()).toBe(true);
    expect(screen.getByLabelText("Opening the editor")).toBeOnTheScreen();
    expect(edit()).toBeNull();

    await drawn();
    // No swap by itself.
    expect(reading()).toBe(true);
    await later(LONGEST_DRAW_MS * 2);
    expect(reading()).toBe(true);

    await fireEvent.press(edit()!);
    expect(editor()).toBe(true);
});

test("very slow: a copy that was found late does not start the wait again", async () => {
    net.copy = false;
    await open();
    await ready();
    await later(SLOW_MS);
    expect(waiting()).toBe(true);

    net.copy = true;
    await again();
    expect(reading()).toBe(true);
});

test("without a connection: the copy at once, saying that editing needs one", async () => {
    net.offline = true;
    await open();
    expect(screen.getByText("Offline. Editing needs a connection")).toBeOnTheScreen();
    expect(waiting()).toBe(false);
    await ready();
    await later(LONGEST_DRAW_MS * 2);
    expect(reading()).toBe(true);
    expect(edit()).toBeNull();
});

test("a connection that goes while the note is on its way brings the copy", async () => {
    await open();
    expect(waiting()).toBe(true);

    net.offline = true;
    await again();
    expect(reading()).toBe(true);
    expect(screen.getByText("Offline. Editing needs a connection")).toBeOnTheScreen();

    // Back again: the copy that was read is not taken away.
    net.offline = false;
    await again();
    await ready();
    await drawn();
    expect(reading()).toBe(true);
    await fireEvent.press(edit()!);
    expect(editor()).toBe(true);
});

test("an editor that cannot be loaded leaves the copy, with another try", async () => {
    await open();
    await later(LONGEST_PAGE_MS);
    expect(reading()).toBe(true);
    expect(screen.getByText("Couldn’t open the editor")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText("Couldn’t open the editor")).toBeNull();
    expect(reading()).toBe(true);
    await ready();
    await drawn();
    // The person asked for the editor.
    expect(editor()).toBe(true);
});

test("a page that never says it has the text is shown all the same after a while", async () => {
    net.copy = false;
    await open();
    await ready();
    await later(LONGEST_DRAW_MS - 1);
    expect(waiting()).toBe(true);
    await later(1);
    expect(editor()).toBe(true);
});

test("a note that is not on the device waits for the text too", async () => {
    net.copy = false;
    await open();
    await ready();
    await later(SLOW_MS * 1.5);
    expect(waiting()).toBe(true);
    await drawn();
    expect(editor()).toBe(true);
});

test("without a connection and without a copy the page says what it can", async () => {
    net.copy = false;
    net.offline = true;
    await open();
    await ready();
    expect(editor()).toBe(true);
});

test("a page that was shown is not covered again when the connection returns", async () => {
    net.copy = false;
    net.offline = true;
    await open();
    await ready();
    expect(editor()).toBe(true);

    Object.assign(net, { offline: false, copy: true });
    await again();
    await later(SLOW_MS);
    expect(editor()).toBe(true);
});

test("another try that fails too does not swap the copy later by itself", async () => {
    await open();
    await later(LONGEST_PAGE_MS);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await later(LONGEST_PAGE_MS);
    expect(screen.getByText("Couldn’t open the editor")).toBeOnTheScreen();

    await act(async () => keptView.retry());
    await ready();
    await drawn();
    expect(reading()).toBe(true);
    expect(edit()).not.toBeNull();
});

test("a note the server does not give is not waited for", async () => {
    net.copy = false;
    net.gone = true;
    await open();
    await ready();
    expect(editor()).toBe(true);
});

test("a copy never comes back over an editor that was in use", async () => {
    await open();
    await ready();
    await drawn();
    expect(editor()).toBe(true);

    net.offline = true;
    await again();
    expect(editor()).toBe(true);
});

test("a heading stops growing before it fills a phone set to large text", async () => {
    net.offline = true;
    await open();
    // Level 2: 21 points, up to 64.
    expect(screen.getByText("Goal").props.maxFontSizeMultiplier).toBeCloseTo(64 / 21);
    // Body text follows the phone all the way.
    expect(screen.getByText("Print two tickets").props.maxFontSizeMultiplier).toBeUndefined();
});
