/** Signing in on the app's own screens, with a scripted server behind the app's own code. */
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Linking, Settings } from "react-native";

import { redirectSystemPath } from "@/app/+native-intent";
import { flow } from "@/features/session/flow";
import { session } from "@/features/session/session";
import { invitationShown } from "@/features/teams/invitation";
import { SESSION_KEYS } from "@shared/session";

import { clearBars } from "./helpers/bars";

const mockWindow = jest.fn<Promise<string | null>, [string]>();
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
        openData: () => null,
        whenStarted: async () => {},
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
async function submitPassword() {
    await fireEvent.changeText(screen.getByLabelText("Email"), " s@example.com ");
    await fireEvent.changeText(screen.getByLabelText("Password"), "pw");
    await press("Sign in");
}

beforeEach(async () => {
    mockServer.mockReset().mockResolvedValue({ status: 200, body: { ended: true } });
    await session.signOut();
    keyStore.values.clear();
    flow.reset();
    invitationShown();
    mockServer.mockReset();
    mockWindow.mockReset();
    mockStartData.mockClear();
    jest.mocked(Settings.get).mockReset();
});

test("email and password open the app, with the data of that team", async () => {
    mockServer.mockResolvedValue(signedIn());
    await open();
    await submitPassword();
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    expect(mockServer).toHaveBeenCalledWith("app/session/password/", {
        email: "s@example.com",
        password: "pw",
    });
    expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t1" }));
});

test("the fields work with password managers", async () => {
    await open();
    expect(screen.getByLabelText("Email").props).toMatchObject({
        textContentType: "username",
        autoComplete: "username",
        keyboardType: "email-address",
        autoCapitalize: "none",
    });
    expect(screen.getByLabelText("Password").props).toMatchObject({
        textContentType: "password",
        autoComplete: "current-password",
        secureTextEntry: true,
    });
    await press("Show password");
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(false);
});

test("an empty form asks for what is missing and sends nothing", async () => {
    await open();
    await press("Sign in");
    expect(screen.getByText("Enter your email.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Email"), "s@example.com");
    await press("Sign in");
    expect(screen.getByText("Enter your password.")).toBeOnTheScreen();
    expect(mockServer).not.toHaveBeenCalled();
});

test.each<[string, Answer, RegExp]>([
    [
        "wrong password",
        refusal(401, { code: "no_active_account" }),
        /do not match.*Google or GitHub/,
    ],
    ["too many tries", refusal(429, { retry_after: 90 }), /Try again in 2 minutes/],
    ["offline", null, /cannot be reached/],
    ["the switch is off", refusal(404, {}), /not available yet/],
    ["not verified", refusal(403, { detail: "email_not_verified" }), /not verified yet/],
    ["the human check", refusal(400, { code: "human_check_failed" }), /human check did not pass/],
])("a refused sign-in says why and keeps the email: %s", async (_, answer, text) => {
    mockServer.mockResolvedValue(answer);
    await open();
    await submitPassword();
    expect(await screen.findByText(text)).toBeOnTheScreen();
    expect(screen.getByLabelText("Email").props.value).toBe(" s@example.com ");
    expect(session.state.status).toBe("signed-out");
});

test("a second press while signing in sends nothing more", async () => {
    let answer!: (value: Answer) => void;
    mockServer.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await submitPassword();
    expect(button("Sign in").props.accessibilityState).toEqual({ disabled: true, busy: true });
    await press("Sign in");
    await press("Continue with Google");
    expect(mockServer).toHaveBeenCalledTimes(1);
    await act(async () => answer(signedIn()));
});

describe("the second step", () => {
    const codeNeeded = refusal(200, { mfa_required: true, mfa_token: "m1", methods: ["totp"] });

    async function reach() {
        mockServer.mockResolvedValueOnce(codeNeeded);
        await open();
        await submitPassword();
        await waitFor(() => expect(screen).toHavePathname("/two-step"));
    }

    test("a six-digit code signs in by itself, also filled in with a space", async () => {
        await reach();
        mockServer.mockResolvedValue(signedIn());
        const field = screen.getByLabelText("Authentication code");
        expect(field.props).toMatchObject({
            textContentType: "oneTimeCode",
            autoComplete: "one-time-code",
            keyboardType: "number-pad",
        });
        await fireEvent.changeText(field, "123 456");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(requests("app/session/mfa/")).toEqual([
            ["app/session/mfa/", { mfa_token: "m1", code: "123456" }],
        ]);
    });

    test("a wrong code says so and stays", async () => {
        await reach();
        mockServer.mockResolvedValue(refusal(401, { code: "invalid_code" }));
        await fireEvent.changeText(screen.getByLabelText("Authentication code"), "123456");
        expect(await screen.findByText(/That code is not right/)).toBeOnTheScreen();
        expect(screen.getByLabelText("Authentication code").props.value).toBe("");
        expect(screen).toHavePathname("/two-step");
    });

    test("a recovery code can be used instead", async () => {
        await reach();
        await press("Use a recovery code");
        await fireEvent.changeText(screen.getByLabelText("Recovery code"), "abcd-ef");
        await press("Verify");
        expect(screen.getByText(/whole recovery code/)).toBeOnTheScreen();
        expect(requests("app/session/mfa/")).toEqual([]);
        mockServer.mockResolvedValue(signedIn());
        await fireEvent.changeText(screen.getByLabelText("Recovery code"), "abcd-efgh-ijkl");
        await press("Verify");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(requests("app/session/mfa/")[0]![1]).toMatchObject({ code: "abcdefghijkl" });
    });

    test("going back while the code is checked signs nobody in", async () => {
        await reach();
        let answer!: (value: Answer) => void;
        mockServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        await fireEvent.changeText(screen.getByLabelText("Authentication code"), "123456");
        await act(async () => router.back());
        mockServer.mockResolvedValue({ status: 200, body: { ended: true } });
        await act(async () => answer(signedIn()));
        expect(session.state.status).toBe("signed-out");
        expect(screen).toHavePathname("/sign-in");
        expect(requests("app/session/end/")).toHaveLength(1);
    });

    test("when the password step is too old, it starts over and says why", async () => {
        await reach();
        mockServer.mockResolvedValue(refusal(401, { code: "mfa_token_invalid" }));
        await fireEvent.changeText(screen.getByLabelText("Authentication code"), "123456");
        await waitFor(() => expect(screen).toHavePathname("/sign-in"));
        expect(screen.getByText(/Enter your password again/)).toBeOnTheScreen();
        expect(flow.get().pending).toBeNull();
    });
});

describe("Google and GitHub", () => {
    const code = "c".repeat(43);
    const answers = (exchange: Answer) =>
        mockServer.mockImplementation((path, body) =>
            path !== "oauth/app/exchange/"
                ? refusal(500, {})
                : body.code
                  ? exchange
                  : refusal(400, { error: "invalid_grant" })
        );
    const comesBack = () =>
        mockWindow.mockImplementation(async (url) => {
            const state = new URL(url).searchParams.get("state");
            return `dev.genosai.app:/oauth?code=${code}&state=${state}`;
        });

    test("the person sees which account it is before anything opens", async () => {
        answers(signedIn());
        comesBack();
        await open();
        await press("Continue with Google");
        await waitFor(() => expect(screen).toHavePathname("/welcome"));
        expect(screen.getByText("Sample")).toBeOnTheScreen();
        expect(screen.getByText("s@example.com")).toBeOnTheScreen();
        expect(mockStartData).not.toHaveBeenCalled();

        const start = new URL(mockWindow.mock.calls[0]![0]);
        expect(start.pathname).toBe("/api/v2/oauth/app/google/start/");
        const [, exchange] = requests("oauth/app/exchange/")[1]!;
        const hash = jest
            .requireActual<typeof import("node:crypto")>("node:crypto")
            .createHash("sha256")
            .update(exchange.code_verifier as string)
            .digest("base64url");
        expect(hash).toBe(start.searchParams.get("code_challenge"));

        await press("Open Genos");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(mockStartData).toHaveBeenCalledTimes(1);
    });

    test("another account: signs this one out", async () => {
        answers(signedIn());
        comesBack();
        await open();
        await press("Continue with GitHub");
        await waitFor(() => expect(screen).toHavePathname("/welcome"));
        mockServer.mockResolvedValue({ status: 200, body: { ended: true } });
        await press("Use another account");
        await waitFor(() => expect(screen).toHavePathname("/sign-in"));
        expect(requests("app/session/end/")).toEqual([
            ["app/session/end/", { renewal_token: "r1" }],
        ]);
        expect(mockStartData).not.toHaveBeenCalled();
    });

    test.each<[string, (url: string) => Promise<string | null>]>([
        ["closed", async () => null],
        [
            "answered for another attempt",
            async () => `dev.genosai.app:/oauth?code=${code}&state=x`,
        ],
        [
            "failed to open",
            async () => {
                throw new Error("no window");
            },
        ],
    ])("a browser that was %s signs nobody in", async (_, window) => {
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        answers(signedIn());
        mockWindow.mockImplementation(window);
        await open();
        await press("Continue with Google");
        expect(await screen.findByText(/did not finish/)).toBeOnTheScreen();
        // Only the question before the browser opened.
        expect(requests("oauth/app/exchange/")).toHaveLength(1);
        spy.mockRestore();
    });

    test("while the server has it switched off, no browser opens", async () => {
        mockServer.mockResolvedValue(refusal(404, {}));
        await open();
        await press("Continue with Google");
        expect(await screen.findByText(/not available yet/)).toBeOnTheScreen();
        expect(mockWindow).not.toHaveBeenCalled();
    });
});

describe("no team known", () => {
    const team = (id: string, isGuest = false) => ({
        teamId: id,
        teamName: `Team ${id}`,
        isGuest,
    });
    const teams = (...found: Answer[]) =>
        mockServer.mockImplementation((path) =>
            path === "team/getMyTeams/" ? (found.shift() ?? null) : signedIn(null)
        );

    test("the only team is chosen by itself", async () => {
        teams(refusal(200, [team("t7")] as never));
        await open();
        await submitPassword();
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t7" }));
        expect(keyStore.values.get(SESSION_KEYS.account)).toContain('"teamId":"t7"');
    });

    test("with several, the person chooses", async () => {
        teams(refusal(200, [team("t7"), team("t8", true)] as never));
        await open();
        await submitPassword();
        expect(await screen.findByText("Choose a team")).toBeOnTheScreen();
        expect(mockStartData).not.toHaveBeenCalled();
        // Each with the letter or picture it has in the app.
        expect(screen.getAllByText("TT", { includeHiddenElements: true })).toHaveLength(2);
        await press("Team t8, Guest");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t8" }));
    });

    /** A person in no team. `start` is what the server says to a workspace of their own. */
    const alone = (start: Answer, more: Record<string, Answer> = {}) => {
        const found: unknown[] = [];
        mockServer.mockImplementation((path) => {
            if (path === "team/getMyTeams/") return { status: 200, body: [...found] };
            if (path === "team/start/") return start;
            const route = Object.keys(more).find((one) => path.startsWith(one));
            return route ? more[route]! : signedIn(null);
        });
        return found;
    };
    const no = (reason: string) => refusal(409, { created: false, reason });
    const made = (id: string) => ({
        status: 201,
        body: { created: true, teamDetails: { teamId: id, teamName: "Sample's workspace" } },
    });

    test("a new person gets a workspace of their own, without a form", async () => {
        alone(made("t9"));
        await open();
        await submitPassword();
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(requests("team/start/")).toEqual([
            [
                "team/start/",
                { team_name: "Sample’s workspace", with_starter: true, language: "en" },
            ],
        ]);
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t9" }));
    });

    test("nothing is made before the person said that it is this account", async () => {
        const found = alone(made("t9"));
        await open();
        await act(async () => {
            const { account, ...tokens } = {
                accessToken: "a1",
                expiresIn: 1800,
                renewalToken: "r1",
                account: { userId: "u1", teamId: null, name: "Sample", email: "s@example.com" },
            };
            await session.start({ ...tokens, account: { ...account, toConfirm: true } });
        });
        expect(await screen.findByText("s@example.com")).toBeOnTheScreen();
        await screen.findByRole("button", { name: "Open Genos" });
        expect(requests("team/start/")).toHaveLength(0);
        await press("Open Genos");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(requests("team/start/")).toHaveLength(1);
        expect(found).toHaveLength(0);
    });

    describe("a tapped invitation", () => {
        const LINK = "https://genosai.dev/accept-invite?token=abc";
        const NOTE = /sign in with the address the invitation was sent to/;
        const invitation = {
            "team/invite/preview/": refusal(200, {
                valid: true,
                invited_email: "s@example.com",
                team_name: "Kiosk Works",
            }),
            "team/invite/accept/": refusal(200, { team_id: "t5" }),
        };
        const card = () => screen.findByLabelText("Kiosk Works, You are invited");

        test("waits for a new person's sign-in, and they join only by a tap", async () => {
            alone(made("t9"), invitation);
            await renderRouter("./src/app", { initialUrl: LINK });
            expect(await screen.findByText(NOTE)).toBeOnTheScreen();
            await submitPassword();
            expect(await card()).toBeOnTheScreen();
            // No workspace of their own beside it, and no other word about how to join.
            expect(requests("team/start/")).toHaveLength(0);
            expect(screen.queryByText(/You were invited to a team/)).toBeNull();
            expect(requests("team/invite/accept/")).toHaveLength(0);
            await press("Join team");
            await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
            expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t5" }));
            // It is done: it does not open again.
            await act(async () => jest.runOnlyPendingTimers());
            expect(screen).toHaveSegments(["(tabs)", "(chats)"]);
        });

        test("tapped on the sign-in screen, opens for who is in a team already", async () => {
            mockServer.mockImplementation((path) => {
                const route = Object.keys(invitation).find((one) => path.startsWith(one));
                return route ? invitation[route as keyof typeof invitation] : signedIn();
            });
            await open();
            expect(screen.queryByText(NOTE)).toBeNull();
            await act(async () => {
                expect(redirectSystemPath({ path: LINK, initial: false })).toBeNull();
            });
            expect(screen.getByText(NOTE)).toBeOnTheScreen();
            await submitPassword();
            await waitFor(() => expect(screen).toHavePathname("/join-team"));
            expect(await card()).toBeOnTheScreen();
            expect(requests("team/invite/accept/")).toHaveLength(0);
        });
    });

    test("a person with a reason to choose is offered two steps, and no form", async () => {
        alone(refusal(404, {}));
        await open();
        await submitPassword();
        expect(await screen.findByText("Your work organizes itself.")).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Start on my own" })).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Delete account" })).toBeOnTheScreen();
        expect(screen.queryByLabelText("Team ID or invitation link")).toBeNull();
        expect(screen.queryByText(/could not be set up/)).toBeNull();
        await press("I have an invitation");
        expect(screen.getByLabelText("Team ID or invitation link")).toBeOnTheScreen();
        // They came for a team of somebody else: none is created from here.
        expect(screen.queryByRole("tab", { name: "Create" })).toBeNull();
        await press("Back");
        expect(screen.getByRole("button", { name: "Start on my own" })).toBeOnTheScreen();
    });

    test("start on my own: who had a team before gets a new one with one press", async () => {
        let asked = 0;
        alone(no("had_team"), {});
        const base = mockServer.getMockImplementation()!;
        mockServer.mockImplementation((path, ...rest) => {
            // The first name is taken by somebody else.
            if (path === "team/create/") {
                return asked++ ? made("t9") : refusal(400, { team_name: ["taken"] });
            }
            return base(path, ...rest);
        });
        await open();
        await submitPassword();
        await screen.findByRole("button", { name: "Start on my own" });
        await press("Start on my own");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        const sent = (requests("team/create/") as [string, Body][]).map(([, body]) => body);
        expect(sent).toHaveLength(2);
        expect(sent[0]).toMatchObject({
            team_name: "Sample’s workspace",
            with_starter: true,
            language: "en",
        });
        expect(sent[1]!.team_name).toMatch(/^Sample’s workspace [0-9a-f]+$/);
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t9" }));
    });

    test("start on my own still works when the automatic way has trouble", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        alone(refusal(500, {}), { "team/create/": made("t9") });
        await open();
        await submitPassword();
        expect(await screen.findByText(/could not be set up/)).toBeOnTheScreen();
        await press("Start on my own");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t9" }));
        spy.mockRestore();
    });

    test("when no workspace could be made, it says so and the press can be repeated", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        alone(refusal(500, {}));
        await open();
        await submitPassword();
        expect(await screen.findByText(/could not be set up/)).toBeOnTheScreen();
        await press("Start on my own");
        expect(requests("team/start/")).toHaveLength(2);
        expect(screen.getByText(/could not be set up/)).toBeOnTheScreen();
        spy.mockRestore();
    });

    test("an invited person is told where the link is", async () => {
        alone(no("invite"));
        await open();
        await submitPassword();
        expect(await screen.findByText(/You were invited to a team/)).toBeOnTheScreen();
    });

    test("whoever asked to join waits here, and the team opens once the owner agreed", async () => {
        const found = alone(no("join_request"), {
            "team/join/requests/": {
                status: 200,
                body: { requests: [{ teamId: "t7", teamName: "Team t7", status: "waiting" }] },
            },
        });
        await open();
        await submitPassword();
        const row = "Team t7, Waiting for the owner to agree";
        expect(await screen.findByLabelText(row)).toBeOnTheScreen();
        await press("Check again");
        expect(screen).toHavePathname("/welcome");
        found.push(team("t7"));
        await press("Check again");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
        expect(mockStartData).toHaveBeenCalledWith(expect.objectContaining({ teamId: "t7" }));
    });

    test("a server that cannot list the requests: it says so without the name", async () => {
        alone(no("join_request"), { "team/join/requests/": refusal(404, {}) });
        await open();
        await submitPassword();
        expect(await screen.findByText(/You asked to join a team/)).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Check again" })).toBeOnTheScreen();
    });

    test("offline, it says so, signs nobody out and can try again", async () => {
        teams(null, refusal(200, [team("t7")] as never));
        await open();
        await submitPassword();
        expect(await screen.findByText(/cannot be reached/)).toBeOnTheScreen();
        expect(session.state.status).toBe("signed-in");
        await press("Try again");
        await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    });
});

test("a sign-out that did not reach the server says so until it did", async () => {
    mockServer.mockResolvedValueOnce(signedIn());
    await open();
    await submitPassword();
    await waitFor(() => expect(screen).toHaveSegments(["(tabs)", "(chats)"]));
    mockServer.mockResolvedValue(refusal(404, {}));
    await act(async () => session.signOut());
    expect(screen).toHavePathname("/sign-in");
    expect(screen.getByText(/session on our server is still open/)).toBeOnTheScreen();
    expect([...keyStore.values.keys()]).toEqual([SESSION_KEYS.ending]);

    mockServer.mockResolvedValue(refusal(200, { ended: true }));
    await press("Try now");
    await waitFor(() => expect(screen.queryByText(/could not be reached/)).toBeNull());
    expect(keyStore.values.size).toBe(0);
});

test("a forgotten password and a new account open the website, not the app", async () => {
    const browser = jest.spyOn(Linking, "openURL").mockResolvedValue();
    await open();
    await fireEvent.press(screen.getByRole("link", { name: "Forgot password?" }));
    expect(browser).toHaveBeenLastCalledWith("https://genosai.dev/signin");
    await fireEvent.press(screen.getByRole("link", { name: "Create an account" }));
    expect(browser).toHaveBeenLastCalledWith("https://genosai.dev/signup");
    await fireEvent.press(screen.getByRole("link", { name: "Privacy Policy" }));
    expect(browser).toHaveBeenLastCalledWith("https://genosai.dev/privacy");
    await fireEvent.press(screen.getByRole("link", { name: "Terms of Service" }));
    expect(browser).toHaveBeenLastCalledWith("https://genosai.dev/terms");
});

test.each([
    ["/two-step", "Authentication code"],
    ["/sign-in-error", "Password"],
])("the simulator job can open %s", async (path, label) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = "1";
    jest.mocked(Settings.get).mockImplementation((key) => (key === "genosTestPath" ? path : null));
    await renderRouter("./src/app", { initialUrl: "/" });
    expect(await screen.findByLabelText(label)).toBeOnTheScreen();
    // The keyboard comes up with this screen: its words must not end up under a clear bar.
    if (path === "/two-step")
        expect(clearBars()).toMatchObject({ "Two-step verification": false });
    if (path === "/sign-in-error") expect(screen.getByText(/do not match/)).toBeOnTheScreen();
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
});
