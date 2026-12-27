/** The server's routes as the app uses them, against scripted answers. */
import type { Transport } from "@shared/api";
import { createAppSession } from "@shared/app-session";

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | "none";

function server(answer: Answer) {
    const sent: { url: string; body: unknown; headers: Record<string, string> }[] = [];
    const send: Transport = async (url, init) => {
        sent.push({
            url,
            body: JSON.parse((init.body as string) ?? "null"),
            headers: init.headers,
        });
        if (answer === "none") throw new Error("offline");
        return {
            status: answer.status,
            json: async () => {
                if (answer.body === undefined) throw new SyntaxError("not JSON");
                return answer.body;
            },
            header: (name) => answer.headers?.[name] ?? null,
        };
    };
    return { sent, app: createAppSession({ base: "https://api.example.test", send }) };
}

const tokens = { access: "a", expires_in: 1800, renewal_token: "r" };
const signedIn = {
    ...tokens,
    account: { user_id: "u", name: "Sample", email: "s@example.com", team_id: null },
};

test("a password sign-in sends the human check and gives a session without a team", async () => {
    const { app, sent } = server({ status: 200, body: signedIn });
    expect(await app.password("s@example.com", "pw", "check")).toEqual({
        kind: "signed-in",
        grant: {
            accessToken: "a",
            expiresIn: 1800,
            renewalToken: "r",
            account: { userId: "u", teamId: null, name: "Sample", email: "s@example.com" },
        },
    });
    expect(sent).toEqual([
        {
            url: "https://api.example.test/api/v2/app/session/password/",
            body: { email: "s@example.com", password: "pw", turnstile_token: "check" },
            headers: { Accept: "application/json", "Content-Type": "application/json" },
        },
    ]);
});

test("a password sign-in of an account with two-step verification asks for the code", async () => {
    const { app } = server({
        status: 200,
        body: { mfa_required: true, mfa_token: "m", methods: ["totp", "passkey"] },
    });
    expect(await app.password("e", "p")).toEqual({
        kind: "code-needed",
        pending: "m",
        passkey: true,
    });
});

test.each<[string, Answer, object]>([
    [
        "wrong password",
        { status: 401, body: { detail: "…", code: "no_active_account" } },
        { problem: "credentials" },
    ],
    [
        "human check",
        { status: 400, body: { code: "human_check_failed" } },
        { problem: "human-check" },
    ],
    [
        "email not verified",
        { status: 403, body: { detail: "email_not_verified" } },
        { problem: "email-not-verified" },
    ],
    [
        "a locked account",
        { status: 429, body: { detail: "…" }, headers: { "Retry-After": "61" } },
        { problem: "too-many-tries", retryAfterSeconds: 61 },
    ],
    [
        "a locked second step",
        { status: 429, body: { code: "mfa_locked", retry_after: 300 } },
        { problem: "too-many-tries", retryAfterSeconds: 300 },
    ],
    ["too many tries, no time", { status: 429, body: {} }, { problem: "too-many-tries" }],
    ["wrong code", { status: 401, body: { code: "invalid_code" } }, { problem: "wrong-code" }],
    [
        "an old password step",
        { status: 401, body: { code: "mfa_token_invalid" } },
        { problem: "expired" },
    ],
    [
        "two-step only",
        { status: 403, body: { error: "mfa_password_only" } },
        { problem: "two-step-needed" },
    ],
    ["suspended", { status: 403, body: { error: "account_inactive" } }, { problem: "suspended" }],
    [
        "a used code",
        { status: 400, body: { error: "invalid_grant" } },
        { problem: "not-finished" },
    ],
    ["the switch is off", { status: 404 }, { problem: "not-ready" }],
    ["a server error page", { status: 502 }, { problem: "server" }],
    ["a page instead of an answer", { status: 200 }, { problem: "server" }],
    ["half an answer", { status: 200, body: tokens }, { problem: "server" }],
    ["no network", "none", { problem: "offline" }],
])("a refused sign-in: %s", async (_, answer, expected) => {
    const { app } = server(answer);
    expect(await app.secondStep("m", "123456")).toEqual({ kind: "refused", ...expected });
});

// The server's answer to a new person Apple gives no address for. Its "code" is for older apps.
test("Sign in with Apple with no email address says so", async () => {
    const { app } = server({
        status: 403,
        body: { error: "email_missing", code: "invalid_grant" },
    });
    const proof = { challengeId: "c", identityToken: "i", authorizationCode: "a", name: "" };
    expect(await app.apple(proof)).toEqual({ kind: "refused", problem: "apple-no-address" });
});

test("renewing gives the new tokens", async () => {
    const { app, sent } = server({ status: 200, body: tokens });
    expect(await app.renew("old")).toEqual({
        kind: "renewed",
        tokens: { accessToken: "a", expiresIn: 1800, renewalToken: "r" },
    });
    expect(sent[0]).toMatchObject({
        url: "https://api.example.test/api/v2/app/session/renew/",
        body: { renewal_token: "old" },
    });
});

test.each<[string, Answer, string]>([
    ["401 session_ended", { status: 401, body: { error: "session_ended" } }, "ended"],
    ["another 401", { status: 401, body: { error: "something" } }, "unavailable"],
    ["a 401 page", { status: 401 }, "unavailable"],
    [
        "session_ended with another status",
        { status: 403, body: { error: "session_ended" } },
        "unavailable",
    ],
    ["409", { status: 409, body: { error: "try_again" } }, "unavailable"],
    ["429", { status: 429 }, "unavailable"],
    ["404", { status: 404 }, "unavailable"],
    ["502", { status: 502 }, "unavailable"],
    ["200 with something else", { status: 200, body: { access: "a" } }, "unavailable"],
    ["no answer", "none", "unavailable"],
])("only session_ended ends a session: %s", async (_, answer, kind) => {
    expect((await server(answer).app.renew("r")).kind).toBe(kind);
});

test.each<[string, Answer, string]>([
    ["200 ended", { status: 200, body: { ended: true } }, "ended"],
    ["200 with a page", { status: 200 }, "unavailable"],
    ["404", { status: 404 }, "unavailable"],
    ["502", { status: 502 }, "unavailable"],
    ["no answer", "none", "unavailable"],
])("only a confirmed sign-out counts: %s", async (_, answer, expected) => {
    expect(await server(answer).app.end("r")).toBe(expected);
});

test.each<[string, Answer, object | null]>([
    ["on", { status: 400, body: { error: "invalid_grant" } }, null],
    [
        "on, but sessions are off",
        { status: 400, body: { error: "invalid_client" } },
        { problem: "not-ready" },
    ],
    ["off", { status: 404 }, { problem: "not-ready" }],
    ["unreachable", "none", { problem: "offline" }],
])("before a browser opens, it is known whether it can work: %s", async (_, answer, expected) => {
    const found = await server(answer).app.browserReady();
    expect(found).toEqual(expected && { kind: "refused", ...expected });
});

test("the browser's address carries only what the server asks for", () => {
    const url = new URL(
        server("none").app.browserStartUrl("google", {
            challenge: "c",
            state: "s",
            returnTo: "dev.genosai.app:/oauth",
        })
    );
    expect(url.origin + url.pathname).toBe(
        "https://api.example.test/api/v2/oauth/app/google/start/"
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
        client_id: "phone",
        redirect_uri: "dev.genosai.app:/oauth",
        code_challenge: "c",
        code_challenge_method: "S256",
        state: "s",
    });
});

const own = "dev.genosai.app:/oauth";
const https = "https://genosai.dev/oauth/app/return";
test.each<[string, Answer, unknown]>([
    ["offered", { status: 200, body: { mac: null, phone: https } }, https],
    ["switched off", { status: 200, body: { mac: https, phone: null } }, own],
    ["a server from before", { status: 200, body: { mac: https } }, own],
    ["an older server still", { status: 404 }, own],
    ["another address", { status: 200, body: { phone: "https://example.test/" } }, own],
    ["no network", "none", { kind: "refused", problem: "offline" }],
    ["a server in trouble", { status: 503 }, { kind: "refused", problem: "server" }],
])("where the browser may come back to: %s", async (_, answer, expected) => {
    const { app, sent } = server(answer);
    expect(await app.browserReturn()).toEqual(expected);
    expect(sent).toEqual([
        {
            url: "https://api.example.test/api/v2/oauth/app/return-address/",
            body: null,
            headers: { Accept: "application/json" },
        },
    ]);
});
