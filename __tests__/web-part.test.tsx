import { render, screen, waitFor } from "@testing-library/react-native";
import { act } from "react";
import { Linking } from "react-native";

import { session } from "@/features/session/session";
import { WebPart } from "@/platform/web-part";
import { isAllowedAddress, pageUrl, parseFromWeb, type WebPartSource } from "@shared/web-part";

const mockView = { injected: [] as string[], props: {} as Record<string, any> };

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
jest.mock("@/platform/key-store", () => ({ keyStore: {}, installMark: {} }));

const page: WebPartSource = { kind: "page", path: "/workspace/notes/my/1" };
const bundled: WebPartSource = { kind: "bundled", html: "<p></p>" };

beforeEach(() => {
    mockView.injected = [];
    jest.spyOn(session, "accessToken").mockResolvedValue("short-lived");
});
afterEach(() => jest.restoreAllMocks());

test.each([
    ["https://genosai.dev/workspace/notes/my/1", page, true],
    ["https://genosai.dev", page, true],
    ["https://genosai.dev?x=1", page, true],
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
    expect(mockView.injected[0]).toContain('if(location.origin==="https://genosai.dev")');
});

test("other addresses are blocked; a tapped link opens outside the app", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await render(<WebPart source={page} />);
    const start = mockView.props.onShouldStartLoadWithRequest;
    expect(start({ url: "https://genosai.dev/x", navigationType: "other" })).toBe(true);
    expect(start({ url: "https://other.example/", navigationType: "other" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(start({ url: "https://other.example/", navigationType: "click" })).toBe(false);
    expect(start({ url: "tel:123", navigationType: "click" })).toBe(false);
    expect(start({ url: "mailto:a@b.example", navigationType: "click" })).toBe(false);
    expect(open.mock.calls).toEqual([["https://other.example/"], ["mailto:a@b.example"]]);
});

test("the view keeps nothing and lets the library open nothing by itself", async () => {
    await render(<WebPart source={bundled} />);
    expect(mockView.props).toMatchObject({
        originWhitelist: ["*"],
        incognito: true,
        allowFileAccess: false,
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
    expect(
        start({ url: "https://other.example/", isTopFrame: false, navigationType: "other" })
    ).toBe(false);
});

test("with no token to be had, the page is told so", async () => {
    jest.spyOn(session, "accessToken").mockResolvedValue(null);
    await render(<WebPart source={page} />);
    await send('{"type":"need-token"}', "https://genosai.dev/x");
    await waitFor(() => expect(mockView.injected[0]).toContain("token-unavailable"));
});
