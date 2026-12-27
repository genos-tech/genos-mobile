/** Which address the browser comes back to, and what happens when iOS refuses the https one. */
import { Platform } from "react-native";

const HTTPS = "https://genosai.dev/oauth/app/return";
const OWN = "dev.genosai.app:/oauth";
const CODE = "c".repeat(43);
const NOT_LINKED =
    "Application with identifier dev.genosai.app is not associated with genosai.dev.";

type Result = { type: string; url?: string; error?: string };
const mockWindow = jest.fn<Promise<Result>, [string, string, { preferUniversalLinks: boolean }]>();
const mockSend = jest.fn();
const mockStart = jest.fn(async (_session: unknown) => {});
let mockSite: string | null = "genosai.dev";

jest.mock("expo-web-browser", () => ({
    openAuthSessionAsync: (...asked: [string, string, { preferUniversalLinks: boolean }]) =>
        mockWindow(...asked),
}));
jest.mock("expo-crypto", () => {
    const crypto = jest.requireActual("node:crypto");
    return {
        getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
        digestStringAsync: async (_: string, text: string) =>
            crypto.createHash("sha256").update(text).digest("base64"),
        CryptoDigestAlgorithm: { SHA256: "SHA-256" },
        CryptoEncoding: { BASE64: "base64" },
    };
});
jest.mock("@/platform/passkey", () => ({
    get passkeySite() {
        return mockSite;
    },
}));
jest.mock("@/platform/apple-sign-in", () => ({}));
jest.mock("@/features/session/test-session", () => ({}));
jest.mock("@/features/session/session", () => {
    const { createAppSession } = jest.requireActual("@shared/app-session");
    return {
        session: { start: (one: unknown) => mockStart(one) },
        appSession: createAppSession({
            base: "https://api.example.test",
            send: (url: string, init: { body?: string }) => mockSend(url, init),
        }),
    };
});

const reply = (status: number, body: unknown) => ({ status, json: async () => body });
let offered: string | null;
const asked = () => mockSend.mock.calls.filter(([url]) => url.endsWith("/return-address/"));
const exchanged = () =>
    mockSend.mock.calls
        .filter(([url]) => url.endsWith("/exchange/"))
        .map(([, init]) => JSON.parse(init.body))
        .filter((body) => body.code)
        .map((body) => body.redirect_uri);
const windows = () =>
    mockWindow.mock.calls.map(([url, returnTo, { preferUniversalLinks }]) => {
        expect(new URL(url).searchParams.get("redirect_uri")).toBe(returnTo);
        expect(preferUniversalLinks).toBe(returnTo === HTTPS);
        return returnTo;
    });
const comesBack = async (url: string, returnTo: string) => {
    const state = new URL(url).searchParams.get("state");
    return { type: "success", url: `${returnTo}?code=${CODE}&state=${state}` };
};
const phone = (version: string, os: typeof Platform.OS = "ios") => {
    jest.replaceProperty(Platform, "OS", os);
    Object.defineProperty(Platform, "Version", { configurable: true, get: () => version });
};
/** A freshly started app: it remembers that iOS refused until then. */
function signIn() {
    let press!: (provider: "google" | "github") => Promise<unknown>;
    jest.isolateModules(() => {
        press = jest.requireActual("@/features/session/sign-in").signInWithBrowser;
    });
    return press;
}

beforeEach(() => {
    offered = HTTPS;
    mockSite = "genosai.dev";
    phone("26.1");
    mockWindow.mockReset().mockImplementation(comesBack);
    mockStart.mockClear();
    mockSend.mockReset().mockImplementation(async (url: string, init: { body?: string }) => {
        if (url.endsWith("/return-address/")) return reply(200, { mac: null, phone: offered });
        if (!JSON.parse(init.body!).code) return reply(400, { error: "invalid_grant" });
        return reply(200, {
            access: "a1",
            expires_in: 1800,
            renewal_token: "r1",
            account: { user_id: "u1", name: "Sample", email: "s@example.com", team_id: "t1" },
        });
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test.each(["17.4", "17.4.1", "18.0", "26.1"])("iOS %s comes back over https", async (version) => {
    phone(version);
    expect(await signIn()("google")).toBeNull();
    expect(windows()).toEqual([HTTPS]);
    expect(exchanged()).toEqual([HTTPS]);
    expect(mockStart).toHaveBeenCalledTimes(1);
});

test.each<[string, () => void]>([
    ["iOS before 17.4", () => phone("17.3.1")],
    ["iOS 16", () => phone("16.4")],
    ["a build that is not linked to the website", () => (mockSite = null)],
    ["Android", () => phone("36", "android")],
])("%s keeps the app's own address, and does not ask", async (_, change) => {
    change();
    expect(await signIn()("google")).toBeNull();
    expect(windows()).toEqual([OWN]);
    expect(exchanged()).toEqual([OWN]);
    expect(asked()).toHaveLength(0);
});

test("a server that does not offer it", async () => {
    offered = null;
    expect(await signIn()("github")).toBeNull();
    expect(windows()).toEqual([OWN]);
});

test.each<[string, () => Promise<Result>]>([
    ["says so", async () => ({ type: "cancel", error: `Failed. ${NOT_LINKED}` })],
    [
        "does not open the window",
        async () => {
            throw new Error("no window");
        },
    ],
])(
    "iOS refuses the https return and %s: the app's own address, until a restart",
    async (_, no) => {
        mockWindow.mockImplementationOnce(no);
        const press = signIn();
        expect(await press("google")).toBeNull();
        expect(windows()).toEqual([HTTPS, OWN]);
        expect(exchanged()).toEqual([OWN]);
        const [first, second] = mockWindow.mock.calls.map(([url]) => new URL(url).searchParams);
        expect(first!.get("state")).not.toBe(second!.get("state"));
        expect(first!.get("code_challenge")).not.toBe(second!.get("code_challenge"));

        await press("google");
        expect(windows()).toEqual([HTTPS, OWN, OWN]);
        await signIn()("google");
        expect(windows()).toEqual([HTTPS, OWN, OWN, HTTPS]);
    }
);

test("a person who closes the window sees no second one", async () => {
    mockWindow.mockResolvedValue({ type: "cancel", error: "WebAuthenticationSession error 1." });
    const press = signIn();
    expect(await press("google")).toEqual({ kind: "refused", problem: "not-finished" });
    expect(windows()).toEqual([HTTPS]);
    await press("google");
    expect(windows()).toEqual([HTTPS, HTTPS]);
    expect(mockStart).not.toHaveBeenCalled();
});

test("an answer at the other address is not taken", async () => {
    mockWindow.mockImplementation((url) => comesBack(url, OWN));
    expect(await signIn()("google")).toEqual({ kind: "refused", problem: "not-finished" });
    expect(exchanged()).toEqual([]);
});
