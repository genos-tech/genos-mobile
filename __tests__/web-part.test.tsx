import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { act } from "react";
import { Linking, Text } from "react-native";

import { session } from "@/features/session/session";
import { servers } from "@/platform/servers";
import { WebPart, type WebPartHandle } from "@/platform/web-part";
import {
    boardPage,
    descriptionPage,
    notePage,
    settingsPage,
    textSizeFor,
} from "@shared/web-address";
import { isAllowedAddress, pageUrl, parseFromWeb, type WebPartSource } from "@shared/web-part";

const mockView = { injected: [] as string[], props: {} as Record<string, any> };

jest.mock("@/features/session/check-account", () => ({ checkAccount: jest.fn() }));
jest.mock("react-native-webview", () => {
    const { useImperativeHandle } = jest.requireActual("react");
    return {
        WebView: ({ ref, ...props }: Record<string, any>) => {
            mockView.props = props;
            useImperativeHandle(ref, () => ({
                injectJavaScript: (code: string) => void mockView.injected.push(code),
                reload: () => {},
            }));
            return null;
        },
    };
});
jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.com", live: null },
}));
jest.mock("@/platform/key-store", () => ({ keyStore: {}, installMark: {} }));
/** What a page was set to show, as the app keeps it for the team. */
const mockChoices = { kept: [] as [string, string | null][], now: {} as Record<string, string> };
const mockState = {
    status: "ready",
    data: {
        viewChoices: {
            subscribe: () => () => {},
            get: () => mockChoices.now,
            keep: (key: string, value: string | null) => void mockChoices.kept.push([key, value]),
        },
    },
};
jest.mock("@/features/data/data", () => ({ useDataState: () => mockState }));

const page: WebPartSource = { kind: "page", path: "/app/workspace/notes/my/1" };
const bundled: WebPartSource = { kind: "bundled", html: "<p></p>" };

beforeEach(() => {
    mockView.injected = [];
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
});
afterEach(() => jest.restoreAllMocks());

test.each([
    ["https://genosai.dev/workspace/notes/my/1", page, true],
    ["https://genosai.dev/app/workspace/notes/my/1?team=t1", page, true],
    ["https://genosai.dev/workspace?x=1", page, true],
    ["https://genosai.dev", page, false],
    ["https://genosai.dev/", page, false],
    ["https://genosai.dev/pricing", page, false],
    ["https://genosai.dev/application", page, false],
    ["https://genosai.dev//other.example/workspace", page, false],
    ["https://genosai.dev.other.example/", page, false],
    ["https://genosai.dev@other.example/", page, false],
    ["https://genosai.dev:8443/", page, false],
    ["https://app.genosai.dev/", page, false],
    ["http://genosai.dev/", page, false],
    ["javascript:alert(1)", page, false],
    ["about:blank", page, false],
    ["about:blank", bundled, true],
    ["https://genosai.dev/", bundled, false],
    ["file:///etc/hosts", bundled, false],
])("%s in a part opened as %o: %s", (url, source, allowed) => {
    expect(isAllowedAddress(url, source)).toBe(allowed);
});

test("a page path stays on the Genos address", () => {
    expect(pageUrl("@other.example")).toBe("https://genosai.dev/@other.example");
});

test.each([
    ['{"type":"ready","extra":1}', { type: "ready" }],
    ['{"type":"open-link","url":"/task/1"}', { type: "open-link", url: "/task/1" }],
    ['{"type":"open-link"}', null],
    ['{"type":"account-changed"}', { type: "account-changed" }],
    ['{"type":"sign-out"}', null],
    ['"ready"', null],
    ["null", null],
    ["not json", null],
    [`{"type":"ready","pad":"${"x".repeat(5000)}"}`, null],
    [42, null],
])("the message %s is read as %o", (data, expected) => {
    expect(parseFromWeb(data)).toEqual(expected);
});

const send = (data: string, url: string) =>
    act(async () => mockView.props.onMessage({ nativeEvent: { data, url } }));

test("the token goes to an allowed page that asks, and only to it", async () => {
    await render(<WebPart source={page} />);
    await send('{"type":"need-token"}', "https://other.example/");
    expect(mockView.injected).toEqual([]);
    await send('{"type":"need-token"}', "https://genosai.dev/workspace/notes/my/1");
    await waitFor(() => expect(mockView.injected).toHaveLength(1));
    expect(mockView.injected[0]).toContain("short-lived");
    expect(mockView.injected[0]).not.toContain("renewal");
    // The page checks where it is again before it takes the token.
    expect(mockView.injected[0]).toContain('if(location.origin==="https://genosai.dev"&&');
});

test("other addresses are blocked; a tapped link opens outside the app", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await render(<WebPart source={page} />);
    const start = mockView.props.onShouldStartLoadWithRequest;
    expect(start({ url: "https://genosai.dev/workspace/x", navigationType: "other" })).toBe(true);
    expect(start({ url: "https://other.example/", navigationType: "other" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(start({ url: "https://other.example/", navigationType: "click" })).toBe(false);
    expect(start({ url: "tel:123", navigationType: "click" })).toBe(false);
    // A frame, such as the page of an HTML note, says "click" for its scripts too.
    expect(
        start({ url: "https://frame.example/", isTopFrame: false, navigationType: "click" })
    ).toBe(false);
    expect(start({ url: "mailto:a@b.example", navigationType: "click" })).toBe(false);
    expect(open.mock.calls).toEqual([["https://other.example/"], ["mailto:a@b.example"]]);
});

test("the page itself, and no frame in it, may hand a key to an authenticator app", async () => {
    const open = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no such app"));
    open.mockClear();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await render(<WebPart source={page} />);
    const start = mockView.props.onShouldStartLoadWithRequest;
    const url = "otpauth://totp/Genos?secret=A";
    expect(start({ url, isTopFrame: false, navigationType: "click" })).toBe(false);
    expect(start({ url, isTopFrame: true, navigationType: "other" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(start({ url, isTopFrame: true, navigationType: "click" })).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
});

test("the view keeps nothing and lets the library open nothing by itself", async () => {
    await render(<WebPart source={bundled} />);
    expect(mockView.props).toMatchObject({
        originWhitelist: ["*"],
        incognito: true,
        allowFileAccess: false,
        limitsNavigationsToAppBoundDomains: true,
        setSupportMultipleWindows: false,
    });
});

test("a page that does not load shows the error screen", async () => {
    await render(<WebPart source={page} />);
    await act(async () => mockView.props.onError({}));
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
});

test("an inline frame loads, but never as the page itself", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await render(<WebPart source={page} />);
    const start = mockView.props.onShouldStartLoadWithRequest;
    expect(start({ url: "about:srcdoc", isTopFrame: false, navigationType: "other" })).toBe(true);
    expect(start({ url: "about:srcdoc", isTopFrame: true, navigationType: "other" })).toBe(false);
    // A note that is a page: from genos-api only, and in its frame only.
    const note = `${servers.api}/h/signed-1`;
    expect(start({ url: note, isTopFrame: false, navigationType: "other" })).toBe(true);
    expect(start({ url: note, isTopFrame: true, navigationType: "other" })).toBe(false);
    const other = `${servers.api}/media/a.html`;
    expect(start({ url: other, isTopFrame: false, navigationType: "other" })).toBe(false);
    expect(
        start({ url: "https://other.example/", isTopFrame: false, navigationType: "other" })
    ).toBe(false);
});

test("the code goes to the start page alone, which alone can ask for it", async () => {
    const asked: string[] = [];
    const ref: { current: WebPartHandle | null } = { current: null };
    await render(
        <WebPart ref={ref} source={page} accept={(message) => !asked.push(message.type)} />
    );
    const site = "https://genosai.dev";
    for (const url of [`${site}/app/workspace/notes/my/1`, `${site}/app/code-boot.html.other`])
        await send('{"type":"code-wanted"}', url);
    expect(asked).toEqual([]);
    await send('{"type":"code-wanted"}', `${site}/app/code-boot.html?next=%2Fapp%2Fidle`);
    expect(asked).toEqual(["code-wanted"]);
    // Asked again where the view is at the moment of handing over.
    ref.current!.tell({ type: "code", files: [] });
    ref.current!.tell({ type: "code-done" });
    ref.current!.tell({ type: "token-unavailable" });
    for (const code of mockView.injected.slice(0, 2))
        expect(code).toContain(
            'if(location.origin==="https://genosai.dev"&&location.pathname==="/app/code-boot.html")'
        );
    expect(mockView.injected[2]).not.toContain("code-boot");
});

test("with no token to be had, the page is told so", async () => {
    jest.spyOn(session, "accessToken").mockResolvedValue(null);
    await render(<WebPart source={page} />);
    await send('{"type":"need-token"}', "https://genosai.dev/workspace/x");
    await waitFor(() => expect(mockView.injected[0]).toContain("token-unavailable"));
});

test("a page that never says it is ready ends in the error screen, and can be tried again", async () => {
    jest.useFakeTimers();
    try {
        await render(<WebPart source={page} cover={<Text>Wait</Text>} />);
        expect(screen.getByText("Wait")).toBeOnTheScreen();
        await act(async () => jest.advanceTimersByTime(30_000));
        await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
        expect(screen.getByText("Wait")).toBeOnTheScreen();
        await send('{"type":"ready"}', "https://genosai.dev/workspace/x");
        await act(async () => jest.advanceTimersByTime(60_000));
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
        expect(screen.queryByText("Wait")).toBeNull();
    } finally {
        jest.useRealTimers();
    }
});

test("writes how long a page took, with the kind of screen and nothing else", async () => {
    const written = jest.spyOn(console, "log").mockImplementation(() => {});
    const source: WebPartSource = {
        kind: "page",
        path: "/app/workspace/tasks/project/7?team=t1&lang=en&view=board",
    };
    await render(<WebPart source={source} cover={<Text>wait</Text>} />);
    for (const type of ["need-token", "ready", "drawn"])
        await act(async () =>
            mockView.props.onMessage({
                nativeEvent: { url: pageUrl(source.path), data: JSON.stringify({ type }) },
            })
        );
    expect(written.mock.calls.map(([event]) => event)).toEqual([
        "[genos] web_screen.opened",
        "[genos] web_screen.token_sent",
        "[genos] web_screen.ready",
        "[genos] web_screen.drawn",
    ]);
    for (const [, fields] of written.mock.calls) {
        expect(fields.view).toBe("BOARD");
        expect(Object.keys(fields).filter((key) => key !== "view" && key !== "ms")).toEqual([]);
    }
});

const reader = { teamId: "t1", language: "ja" };

test("a note and a description follow every text size, the other pages the ordinary ones", () => {
    expect(textSizeFor(notePage("task", "9", reader), 3.571)).toBe(357);
    expect(textSizeFor(descriptionPage(1, "9", reader), 2)).toBe(200);
    expect(textSizeFor(boardPage(1, reader), 3.571)).toBe(135);
    expect(textSizeFor(settingsPage(reader), 1.118)).toBe(112);
    expect(textSizeFor(boardPage(1, reader), 0.823)).toBe(82);
});

const sized = (percent: number) => `webkitTextSizeAdjust="${percent}%"`;

test("a page is drawn at the iPhone's text size, and again when the kept view goes on", async () => {
    let fontScale = 1.353;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.spyOn(require("react-native"), "useWindowDimensions").mockImplementation(() => ({
        width: 390,
        height: 844,
        scale: 3,
        fontScale,
    }));
    const part = (shownPath?: string) => (
        <WebPart source={{ kind: "page", path: "/app/idle" }} shownPath={shownPath} />
    );
    const view = await render(part());
    expect(mockView.props.injectedJavaScriptBeforeContentLoaded).toContain(sized(135));
    expect(mockView.injected).toEqual([]);
    // The size is changed on the iPhone while the app is open.
    fontScale = 2.143;
    await view.rerender(part(boardPage(1, reader)));
    expect(mockView.injected).toEqual([]);
    await view.rerender(part(notePage("personal", "1", reader)));
    expect(mockView.injected.at(-1)).toContain(sized(214));
    // The start-up script is not touched: changing it would drop what the page says just then.
    expect(mockView.props.injectedJavaScriptBeforeContentLoaded).toContain(sized(135));
    // Said again once a load ends, for a change that came while it was loading.
    const before = mockView.injected.length;
    await act(async () => mockView.props.onLoadEnd());
    expect(mockView.injected).toHaveLength(before + 1);
    expect(mockView.injected.at(-1)).toContain(sized(214));
    // A view built anew, after the system ended the page's process, starts with what holds now.
    await act(async () => mockView.props.onContentProcessDidTerminate());
    expect(mockView.props.injectedJavaScriptBeforeContentLoaded).toContain(sized(214));
});

test("a page gets what was chosen on it before, and each change of a choice is kept", async () => {
    mockChoices.now = { "taskFilters:board:7": '{"tags":["</script>"]}' };
    await render(<WebPart source={page} />);
    expect(mockView.props.injectedJavaScriptBeforeContentLoaded).toContain(
        `window.genosViewChoices=${JSON.stringify(mockChoices.now)};`
    );
    const say = async (message: object) => {
        await act(async () =>
            mockView.props.onMessage({
                nativeEvent: { url: pageUrl(page.path), data: JSON.stringify(message) },
            })
        );
    };
    await say({ type: "view-choice", key: "genos.taskStats.teamLoad.u1", value: "1" });
    await say({ type: "view-choice", key: "taskFilters:board:7", value: null });
    // Not a choice: who is signed in, a long text, a number.
    await say({ type: "view-choice", key: "userId", value: "u2" });
    await say({ type: "view-choice", key: "taskFilters:board:7", value: "x".repeat(4001) });
    await say({ type: "view-choice", key: "taskFilters:board:7", value: 1 });
    expect(mockChoices.kept).toEqual([
        ["genos.taskStats.teamLoad.u1", "1"],
        ["taskFilters:board:7", null],
    ]);
});
