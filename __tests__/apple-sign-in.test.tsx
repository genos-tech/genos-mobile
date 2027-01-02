/** Sign in with Apple, with a scripted server and a scripted Apple behind the app's own code. */
import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Linking, Settings } from "react-native";

import { flow } from "@/features/session/flow";
import { session } from "@/features/session/session";

const mockWindow = jest.fn<Promise<string | null>, [string]>();
const mockSheet = jest.fn<Promise<unknown>, [{ nonce?: string }]>();
jest.mock("expo-apple-authentication", () => {
    const { Pressable, Text } = jest.requireActual("react-native");
    return {
        isAvailableAsync: async () => true,
        signInAsync: (options: { nonce?: string }) => mockSheet(options),
        formatFullName: ({ givenName, familyName }: Record<string, string>) =>
            `${givenName ?? ""} ${familyName ?? ""}`,
        AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
        AppleAuthenticationButtonType: { SIGN_IN: 0 },
        AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1 },
        AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) => (
            <Pressable accessibilityRole="button" onPress={onPress}>
                <Text>Sign in with Apple</Text>
            </Pressable>
        ),
    };
});
type Body = Record<string, unknown>;
type Answer = { status: number; body: unknown } | null;
const mockServer = jest.fn<Answer | Promise<Answer>, [string, Body]>();
const mockStartData = jest.fn(async (_account: unknown) => null);

jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: null },
}));
jest.mock("@/platform/http", () => ({
    send: async (url: string, init: { body?: string }) => {
        // Asked at every start, with or without a session.
        if (url.endsWith("/app/versions/")) return { status: 200, json: async () => ({}) };
        const answer = await mockServer(
            url.replace("https://api.example.test/api/v2/", ""),
            JSON.parse(init.body ?? "{}")
        );
        if (!answer) throw new Error("offline");
        return { status: answer.status, json: async () => answer.body };
    },
}));
jest.mock("expo-web-browser", () => ({
    openAuthSessionAsync: async (url: string) => {
        const back = await mockWindow(url);
        return back ? { type: "success", url: back } : { type: "cancel" };
    },
}));
jest.mock("expo-crypto", () => {
    const crypto = jest.requireActual("node:crypto");
    return {
        getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
        digestStringAsync: async (_: string, text: string) =>
            crypto.createHash("sha256").update(text).digest("base64"),
        CryptoDigestAlgorithm: { SHA256: "SHA-256" },
        CryptoEncoding: { BASE64: "base64" },
        randomUUID: () => "id",
    };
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
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));

const { keyStore } = jest.requireMock("@/platform/key-store");
const signedIn = (team: string | null = "t1") => ({
    status: 200,
    body: {
        access: "a1",
        expires_in: 1800,
        renewal_token: "r1",
        account: { user_id: "u1", name: "Sample", email: "s@example.com", team_id: team },
    },
});
const refusal = (status: number, body: Body) => ({ status, body });
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.press(button(name));
const requests = (path: string) => mockServer.mock.calls.filter(([url]) => url === path);

async function open() {
    await renderRouter("./src/app", { initialUrl: "/" });
    await screen.findByText("Sign in to Genos");
}

const credential = {
    identityToken: "id-token",
    authorizationCode: "auth-code",
    fullName: { givenName: "Sam", familyName: "Sample" },
};
const RELAY = "x1y2@privaterelay.appleid.com";
const termsNeeded = {
    status: 200,
    body: { terms_required: true, signup_token: "held", email: RELAY },
};

/** The server with Sign in with Apple on. */
const serves = (answers: Record<string, Answer>) =>
    mockServer.mockImplementation((path) => {
        if (path === "app/session/apple/nonce/") {
            return { status: 200, body: { challenge_id: "c1", nonce: "n1" } };
        }
        return answers[path] ?? refusal(500, {});
    });

async function pressApple() {
    await open();
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
}

beforeEach(async () => {
    mockServer.mockReset().mockResolvedValue({ status: 200, body: { ended: true } });
    await session.signOut();
    keyStore.values.clear();
    flow.reset();
    mockServer.mockReset();
    mockSheet.mockReset().mockResolvedValue(credential);
    mockStartData.mockClear();
    jest.mocked(Settings.get).mockReset();
});

test("while the server has it switched off, there is no Apple button", async () => {
    mockServer.mockResolvedValue(refusal(404, {}));
    await open();
    await waitFor(() => expect(requests("app/session/apple/nonce/")).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Sign in with Apple" })).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeOnTheScreen();
});

test("a person with an account is signed in, and Apple got the server's nonce", async () => {
    serves({ "app/session/apple/": signedIn() });
    await pressApple();
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    expect(mockSheet).toHaveBeenCalledWith(expect.objectContaining({ nonce: "n1" }));
    expect(requests("app/session/apple/")).toEqual([
        [
            "app/session/apple/",
            {
                challenge_id: "c1",
                identity_token: "id-token",
                authorization_code: "auth-code",
                name: "Sam Sample",
            },
        ],
    ]);
});

test("closing Apple's sheet says nothing and sends nothing", async () => {
    mockSheet.mockRejectedValue(Object.assign(new Error("no"), { code: "ERR_REQUEST_CANCELED" }));
    serves({});
    await pressApple();
    expect(requests("app/session/apple/")).toHaveLength(0);
    expect(screen.queryByText(/did not finish/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in with Apple" })).toBeOnTheScreen();
});

test("a new person agrees to the terms before an account is made", async () => {
    serves({ "app/session/apple/": termsNeeded, "app/session/apple/create/": signedIn() });
    await pressApple();
    expect(await screen.findByText(RELAY)).toBeOnTheScreen();
    expect(screen.getByText("Apple forwards mail from Genos to you.")).toBeOnTheScreen();
    expect(requests("app/session/apple/create/")).toHaveLength(0);

    const site = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await fireEvent.press(screen.getByRole("link", { name: "Terms of Service" }));
    await fireEvent.press(screen.getByRole("link", { name: "Privacy Policy" }));
    await fireEvent.press(
        screen.getByRole("link", { name: "Our Community Rules say what is not allowed here." })
    );
    expect(site.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
        "/terms",
        "/privacy",
        "/community-rules",
    ]);

    await press("Agree and create account");
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    expect(requests("app/session/apple/create/")).toEqual([
        [
            "app/session/apple/create/",
            {
                signup_token: "held",
                accepted_terms: true,
                team_name: "Sam Sample’s workspace",
                // The example content of the new team is written in the app's language.
                language: "en",
            },
        ],
    ]);
});

test.each([
    ["x1y2@private.icloud.com", true],
    ["sam@icloud.com", false],
    ["sam@example.com", false],
])("the forwarding line for %s is shown: %s", async (email, hidden) => {
    serves({ "app/session/apple/": { status: 200, body: { ...termsNeeded.body, email } } });
    await pressApple();
    expect(await screen.findByText(email)).toBeOnTheScreen();
    expect(screen.queryByText("Apple forwards mail from Genos to you.") !== null).toBe(hidden);
});

test("a person who has an account goes back to the other ways", async () => {
    serves({ "app/session/apple/": termsNeeded });
    await pressApple();
    await fireEvent.press(
        await screen.findByRole("button", { name: "I already have an account" })
    );
    expect(screen.getByText("Sign in the way you did before.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeOnTheScreen();
    expect(requests("app/session/apple/create/")).toHaveLength(0);
});

test("an email that has an account says which way to use", async () => {
    serves({ "app/session/apple/": refusal(403, { error: "email_in_use", primary: "google" }) });
    await pressApple();
    expect(
        await screen.findByText(
            "There is already a Genos account with this email. Continue with Google below."
        )
    ).toBeOnTheScreen();
});

test("a sign-in that waited too long starts over", async () => {
    serves({
        "app/session/apple/": termsNeeded,
        "app/session/apple/create/": refusal(400, { error: "invalid_grant" }),
    });
    await pressApple();
    await fireEvent.press(await screen.findByRole("button", { name: "Agree and create account" }));
    expect(await screen.findByText("Sign in with Apple did not finish. Try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in with Apple" })).toBeOnTheScreen();
});

test("the name Apple told the first time is still used after going back", async () => {
    serves({ "app/session/apple/": termsNeeded, "app/session/apple/create/": signedIn() });
    await pressApple();
    await fireEvent.press(
        await screen.findByRole("button", { name: "I already have an account" })
    );
    // Apple says it only the first time.
    mockSheet.mockResolvedValue({ ...credential, fullName: null });
    await fireEvent.press(screen.getByRole("button", { name: "Sign in with Apple" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Agree and create account" }));
    await waitFor(() => expect(requests("app/session/apple/create/")).toHaveLength(1));
    expect(requests("app/session/apple/create/")[0]![1]).toMatchObject({
        team_name: "Sam Sample’s workspace",
        language: "en",
    });
});

test("a server that cannot reach Apple is not called a phone without a connection", async () => {
    serves({});
    await open();
    const apple = await screen.findByRole("button", { name: "Sign in with Apple" });
    mockServer.mockResolvedValue(refusal(503, { error: "apple_unavailable" }));
    await fireEvent.press(apple);
    expect(await screen.findByText("Apple didn’t answer. Try again in a moment.")).toBeTruthy();
    expect(mockSheet).not.toHaveBeenCalled();
});
