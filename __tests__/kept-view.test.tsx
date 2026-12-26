/** The one web view the app keeps and moves to the screen that needs it (MIP-3847). */
import { router, Stack } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { Linking, Text } from "react-native";

import { checkAccount } from "@/features/session/check-account";
import { session, useSessionState } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { keptView } from "@/features/web/kept-view";
import { KeptViewKeeper, LONGEST_PAGE_MS, WARM_AFTER_MS } from "@/features/web/kept-view-keeper";
import { KeptWebPart } from "@/features/web/kept-web-part";
import { keepCode } from "@/platform/web-code";

import type { Bar } from "@shared/web-part";

import { say, web } from "./helpers/kept-web";

jest.mock("react-native-webview", () => jest.requireActual("./helpers/kept-web").webViewMock);
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "starting" }) }));
jest.mock("@/features/session/check-account", () => ({ checkAccount: jest.fn(async () => {}) }));
jest.mock("@/platform/web-code", () => ({
    storedCode: jest.fn(async () => [["/assets/a.js", "0".repeat(64), "a();"]]),
    keepCode: jest.fn(async () => {}),
}));

const opened = jest.fn();
const copied = jest.fn();
/** What each screen's top bar was last given. */
const bars = new Map<string, { bar: Bar | null; press: (id: string) => void }>();
const hold = (name: string) => (bar: Bar | null, press: (id: string) => void) =>
    void bars.set(name, { bar, press });
const lines: [string, object][] = [];

function Layout() {
    const state = useSessionState();
    return (
        <>
            {state.status === "signed-in" ? <KeptViewKeeper /> : null}
            <Stack />
        </>
    );
}

/** A screen that shows a page of the web app: the note of its name. */
const noteScreen = (name: string) =>
    function NoteOfThatName() {
        const state = useSessionState();
        const teamId = state.status === "signed-in" ? state.account.teamId : null;
        if (!teamId) return null;
        return (
            <KeptWebPart
                path={`/app/workspace/notes/my/${name}?team=${teamId}&lang=en`}
                cover={<Text>{`cover ${name}`}</Text>}
                onOpenLink={(url) => opened(name, url)}
                onClose={() => router.back()}
                onBar={hold(name)}
                onCopyLink={(url) => copied(name, url)}
            />
        );
    };

const routes = {
    _layout: Layout,
    index: () => <Text>home</Text>,
    a: noteScreen("1"),
    b: noteScreen("2"),
    native: () => <Text>a native screen</Text>,
};

const start = () => renderRouter(routes, { initialUrl: "/" });
const go = (path: string) => act(async () => router.push(path));
const back = () => act(async () => router.back());
const ready = () => say({ type: "ready" });
const covered = (name: string) =>
    screen.queryByText(`cover ${name}`, { includeHiddenElements: true }) !== null;
/** The name of the screen whose place the view is in; null: it waits. */
const holder = () => {
    const portal = screen.queryByTestId(/^portal:/, { includeHiddenElements: true });
    return (portal?.props.testID as string | undefined)?.slice("portal:".length) || null;
};
const teamId = testGrant().account.teamId!;
const page = (name: string, team = teamId) =>
    `https://genosai.dev/app/workspace/notes/my/${name}?team=${team}&lang=en`;
const idle = (team = teamId) => `https://genosai.dev/app/idle?team=${team}&lang=en`;

beforeEach(async () => {
    web.reset();
    opened.mockClear();
    copied.mockClear();
    bars.clear();
    lines.length = 0;
    jest.spyOn(console, "log").mockImplementation((...line) => {
        lines.push(line as [string, object]);
    });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
    await session.start(testGrant());
});
afterEach(() => jest.restoreAllMocks());

describe("the web app starts once", () => {
    test("one view for every screen, sent from page to page, its first address unchanged", async () => {
        await start();
        await go("/a");
        const source = web.view()!.props.source;
        expect(web.page()).toBe(page("1"));
        await ready();
        await back();
        expect(web.page()).toBe(idle());
        await go("/b");
        expect(web.page()).toBe(page("2"));
        await ready();
        expect(web.views).toHaveLength(1);
        // A new source would load the whole web app again.
        expect(web.view()!.props.source).toEqual(source);
        expect(covered("2")).toBe(false);
    });

    test("each page it is sent to has a number of its own", async () => {
        await start();
        await go("/a");
        await back();
        await go("/a");
        const numbers = web.view()!.addresses.map((address) => /kept=(\d+)$/.exec(address)![1]);
        expect(new Set(numbers).size).toBe(numbers.length);
        expect(numbers).toHaveLength(3);
    });

    test("is got ready a moment after the app opens, on a page that shows nothing", async () => {
        await start();
        expect(web.view()).toBeUndefined();
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS));
        expect(web.page()).toBe(idle());
        expect(holder()).toBeNull();
        await go("/a");
        expect(web.views).toHaveLength(1);
        expect(web.page()).toBe(page("1"));
        expect(covered("1")).toBe(true);
        await ready();
        expect(covered("1")).toBe(false);
    });

    test("a screen that was left for a native one finds its page as it was", async () => {
        await start();
        await go("/a");
        await ready();
        const visits = web.view()!.addresses.length;
        await go("/native");
        await back();
        expect(web.view()!.addresses).toHaveLength(visits);
        expect(covered("1")).toBe(false);
    });
});

describe("the code the phone keeps", () => {
    const BOOT = "https://genosai.dev/app/code-boot.html?next=%2Fapp%2Fidle";

    test("the view starts on the page that takes it, on the way to its own", async () => {
        await start();
        await go("/a");
        const { uri } = web.view()!.props.source;
        const address = new URL(uri);
        expect(`${address.origin}${address.pathname}`).toBe(
            "https://genosai.dev/app/code-boot.html"
        );
        expect(address.searchParams.get("next")).toMatch(
            /^\/app\/workspace\/notes\/my\/1\?.*kept=\d+$/
        );
    });

    test("that page is given what the phone has, and then told that this was all", async () => {
        await start();
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS));
        await say({ type: "code-wanted" }, BOOT);
        expect(web.view()!.told).toEqual([
            { type: "code", files: [["/assets/a.js", "0".repeat(64), "a();"]] },
            { type: "code-done" },
        ]);
    });

    test("where that page does not load, the next view goes to its page without it", async () => {
        await start();
        web.silent = true;
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS));
        const first = web.view()!;
        expect(first.props.source.uri).toContain("/app/code-boot.html");
        // An older web app answers 404 there, before any page has said a thing.
        await act(async () => first.props.onHttpError({ nativeEvent: {} }));
        web.silent = false;
        await go("/a");
        expect(web.view()).not.toBe(first);
        expect(web.view()!.props.source.uri).not.toContain("code-boot");
        expect(web.page()).toBe(page("1"));
    });

    test("the files a view names are kept, and only from a page of Genos", async () => {
        await start();
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS));
        await say({ type: "code-list", paths: ["/assets/a.js"] }, "https://example.com/app/x");
        expect(keepCode).not.toHaveBeenCalled();
        await say({ type: "code-list", paths: ["/assets/a.js"] });
        expect(keepCode).toHaveBeenCalledWith(["/assets/a.js"]);
    });
});

describe("a screen never shows the page of another", () => {
    test("the cover is up from the change of screen until the new page says it is there", async () => {
        await start();
        await go("/a");
        expect(covered("1")).toBe(true);
        await ready();
        expect(covered("1")).toBe(false);
        const first = web.visit()!;

        await go("/b");
        // Both: the screen the view left, and the one it went to.
        expect(covered("1")).toBe(true);
        expect(covered("2")).toBe(true);
        // A late word of the page before lifts nothing.
        await say({ type: "ready", visit: first });
        expect(covered("2")).toBe(true);
        await ready();
        expect(covered("2")).toBe(false);
        expect(covered("1")).toBe(true);
    });

    test("no state on the way lets a screen show it before its own page is ready", async () => {
        const readyVisits = new Set<number>();
        const wrong: string[] = [];
        const stop = keptView.subscribe(() => {
            const state = keptView.state();
            if (state.ready && !readyVisits.has(state.visit)) wrong.push(`visit ${state.visit}`);
        });
        const own = keptView.ready;
        jest.spyOn(keptView, "ready").mockImplementation((visit) => {
            readyVisits.add(visit);
            return own(visit);
        });
        await start();
        await go("/a");
        await ready();
        await go("/b");
        await ready();
        await back();
        await ready();
        await back();
        await go("/b");
        await ready();
        expect(wrong).toEqual([]);
        stop();
    });

    test("closing the screen on top gives the view back to the one under it, covered anew", async () => {
        await start();
        await go("/a");
        await ready();
        const under = holder();
        await go("/b");
        await ready();
        expect(holder()).not.toBe(under);
        await back();
        expect(holder()).toBe(under);
        expect(web.page()).toBe(page("1"));
        expect(covered("1")).toBe(true);
        await ready();
        expect(covered("1")).toBe(false);
        expect(web.views).toHaveLength(1);
    });

    test("links and ways back of the page before, or for a screen behind, do nothing", async () => {
        await start();
        await go("/a");
        const first = web.visit()!;
        await go("/b");
        await say({ type: "open-link", url: "https://other.example/", visit: first });
        await say({ type: "close", visit: first });
        expect(opened).not.toHaveBeenCalled();
        expect(screen).toHavePathname("/b");
        await ready();
        await say({ type: "open-link", url: "https://other.example/" });
        expect(opened).toHaveBeenCalledWith("2", "https://other.example/");

        opened.mockClear();
        await go("/native");
        await say({ type: "open-link", url: "https://other.example/" });
        await say({ type: "close" });
        expect(opened).not.toHaveBeenCalled();
        expect(screen).toHavePathname("/native");
        // Asked again once the screen is in front, so that the page can say it again.
        const before = web.visit()!;
        await back();
        expect(web.visit()).toBeGreaterThan(before);
        await say({ type: "close" });
        expect(screen).not.toHavePathname("/b");
    });
});

describe("it is destroyed with the sign-in", () => {
    test("at sign-out: no view is left, and none until somebody signs in", async () => {
        await start();
        await go("/a");
        await ready();
        await act(async () => session.signOut());
        expect(web.view()).toBeUndefined();
        expect(web.views.every((view) => view.gone)).toBe(true);
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS * 2));
        expect(web.view()).toBeUndefined();
    });

    test("for another team or person: a new view, after the old one is gone", async () => {
        await start();
        await go("/a");
        await ready();
        const old = web.views[0]!;
        const goneWhenBuilt: boolean[] = [];
        const push = web.views.push.bind(web.views);
        web.views.push = (...views) => {
            goneWhenBuilt.push(old.gone);
            return push(...views);
        };
        const grant = testGrant();
        await act(async () =>
            session.start({ ...grant, account: { ...grant.account, teamId: "team-two" } })
        );
        expect(goneWhenBuilt).toEqual([true]);
        expect(web.page()).toBe(page("1", "team-two"));
        expect(covered("1")).toBe(true);
    });
});

describe("the rules of a web part stay", () => {
    test("it keeps nothing on the phone, and nothing else may be opened or heard", async () => {
        const openUrl = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
        await start();
        await act(async () => jest.advanceTimersByTime(WARM_AFTER_MS));
        await go("/a");
        const view = web.view()!;
        expect(view.props).toMatchObject({
            incognito: true,
            allowFileAccess: false,
            setSupportMultipleWindows: false,
            javaScriptCanOpenWindowsAutomatically: false,
            originWhitelist: ["*"],
        });
        const load = view.props.onShouldStartLoadWithRequest;
        expect(load({ url: "https://genosai.dev/workspace/x", navigationType: "other" })).toBe(
            true
        );
        expect(load({ url: "https://other.example/", navigationType: "other" })).toBe(false);
        expect(openUrl).not.toHaveBeenCalled();

        // Another site, also with the number of the visit.
        await say({ type: "ready" }, "https://other.example/");
        await say({ type: "need-token" }, "https://other.example/");
        expect(covered("1")).toBe(true);
        expect(session.accessToken).not.toHaveBeenCalled();
        await say({ type: "need-token" });
        expect(session.accessToken).toHaveBeenCalledTimes(1);
    });

    test("a change of account said from behind another screen closes nothing", async () => {
        await start();
        await go("/a");
        await ready();
        await go("/native");
        await say({ type: "account-changed" });
        expect(checkAccount).toHaveBeenCalled();
        expect(screen).toHavePathname("/native");
    });

    test("the app asks the server when the account changed there", async () => {
        await start();
        await go("/a");
        await ready();
        await say({ type: "account-changed" });
        expect(checkAccount).toHaveBeenCalled();
    });
});

describe("the top bar of a screen", () => {
    const barOf = (title: string) => ({
        type: "bar",
        title,
        buttons: [{ id: "a/ask", label: "Ask", icon: "ai" }],
        menu: [],
    });
    const taps = () => web.view()!.told.filter(({ type }) => type === "bar-action");

    test("is given by the page of that screen, and a tap goes back to it", async () => {
        await start();
        await go("/a");
        await say(barOf("One"));
        await ready();
        expect(bars.get("1")!.bar).toMatchObject({ title: "One", buttons: [{ id: "a/ask" }] });
        await act(async () => bars.get("1")!.press("a/ask"));
        expect(taps()).toEqual([{ type: "bar-action", id: "a/ask" }]);
    });

    test("loses its buttons with the view, and a tap on them reaches no other page", async () => {
        await start();
        await go("/a");
        await say(barOf("One"));
        await ready();
        const first = web.visit()!;
        const { press } = bars.get("1")!;
        await go("/b");
        expect(bars.get("1")!.bar).toEqual({ title: "One", buttons: [], menu: [] });
        await act(async () => press("a/ask"));
        expect(taps()).toEqual([]);
        // A late bar of the page before, and the empty one of its end, give the new one nothing.
        await say({ ...barOf("Old"), visit: first });
        await say({ type: "bar", title: "", buttons: [], menu: [] });
        expect(bars.has("2")).toBe(false);
        await say(barOf("Two"));
        await ready();
        expect(bars.get("2")!.bar).toMatchObject({ title: "Two" });
        expect(bars.get("1")!.bar).toMatchObject({ title: "One", buttons: [] });
        // Back: the first screen's page is drawn again and says its bar again.
        await back();
        await say(barOf("One"));
        await ready();
        expect(bars.get("1")!.bar).toMatchObject({ title: "One", buttons: [{ id: "a/ask" }] });
    });

    test("is kept up to date behind a native screen; a copy is taken only in front", async () => {
        const url = "https://genosai.dev/workspace/notes/my/1";
        await start();
        await go("/a");
        await ready();
        await say({ type: "copy-link", url });
        expect(copied).toHaveBeenCalledWith("1", url);
        copied.mockClear();
        await go("/native");
        await say(barOf("Renamed"));
        expect(bars.get("1")!.bar).toMatchObject({ title: "Renamed" });
        await say({ type: "copy-link", url });
        expect(copied).not.toHaveBeenCalled();
    });
});

describe("when something goes wrong", () => {
    test("a web app that cannot be sent on: every screen has a view of its own, as before", async () => {
        web.old = true;
        await start();
        await go("/a");
        // Its first word without a number.
        await ready();
        expect(web.view()!.props.source.uri).toBe(page("1"));
        expect(web.views[0]!.gone).toBe(true);
        await ready();
        expect(covered("1")).toBe(false);
        await go("/b");
        expect(web.view()!.props.source.uri).toBe(page("2"));
        expect(web.views.filter((view) => !view.gone)).toHaveLength(2);
    });

    test("the system ended the view's process: it is built anew, covered", async () => {
        await start();
        await go("/a");
        await ready();
        await act(async () => web.view()!.props.onContentProcessDidTerminate({}));
        expect(web.views).toHaveLength(2);
        expect(web.views[0]!.gone).toBe(true);
        expect(web.page()).toBe(page("1"));
        expect(covered("1")).toBe(true);
        await ready();
        expect(covered("1")).toBe(false);
    });

    test("ended while it waits, it is built when a screen asks", async () => {
        await start();
        await go("/a");
        await back();
        await act(async () => web.view()!.props.onContentProcessDidTerminate({}));
        expect(web.view()).toBeUndefined();
        await go("/b");
        expect(web.page()).toBe(page("2"));
    });

    test("a page that does not load shows the error screen, and can be tried again", async () => {
        await start();
        await go("/a");
        await act(async () => web.view()!.props.onError({}));
        expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
        expect(web.view()).toBeUndefined();
        await act(async () => screen.getByRole("button", { name: "Try again" }).props.onClick({}));
        expect(web.page()).toBe(page("1"));
        await ready();
        expect(covered("1")).toBe(false);
    });

    test("a page that never says it is there ends the same way", async () => {
        await start();
        await go("/a");
        await act(async () => jest.advanceTimersByTime(LONGEST_PAGE_MS));
        expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
    });

    test("code that did not arrive: the view is built anew for the next screen", async () => {
        await start();
        await go("/a");
        await say({ type: "ready", failed: true });
        await back();
        await go("/b");
        expect(web.views).toHaveLength(2);
        expect(web.page()).toBe(page("2"));
    });
});

test("says how long a screen took, with nothing of the person", async () => {
    await start();
    await go("/a");
    await ready();
    await say({ type: "drawn" });
    const events = lines.map(([event]) => event);
    expect(events).toEqual([
        "[genos] web_screen.opened",
        "[genos] web_screen.ready",
        "[genos] web_screen.drawn",
    ]);
    expect(lines[0]![1]).toEqual({ view: "NOTE", warm: false });
    expect(lines[1]![1]).toEqual({ view: "NOTE", ms: expect.any(Number) });
    expect(JSON.stringify(lines)).not.toContain("test-team");
});
