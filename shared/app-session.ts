/**
 * The server's routes for the session of the phone app: signing in, renewing and signing out.
 *
 * "This session is over" is one answer only, 401 with `session_ended`. Everything else that is
 * not a success, no answer included, means "try again later".
 */
import type { Reply, Transport } from "./api";
import type { Account, Grant, RenewAnswer, SessionServer, Tokens } from "./session";

/** Why a sign-in did not work, as far as the server says. */
export type SignInProblem =
    /** The address and the password do not match. It does not say whether the address is known. */
    | "credentials"
    | "email-not-verified"
    | "human-check"
    | "wrong-code"
    /** The password step was too long ago, or the password changed since. */
    | "expired"
    | "too-many-tries"
    /** The account uses two-step verification, which works with the password only. */
    | "two-step-needed"
    | "suspended"
    /** The browser sign-in was closed, cancelled, or its answer was not for this app. */
    | "not-finished"
    | "offline"
    /** Signing in from the app is not switched on. */
    | "not-ready"
    | "server"
    /** Apple's sign-in did not go through, or waited too long. */
    | "apple-failed"
    /** The server could not reach Apple. */
    | "apple-unavailable"
    /** Apple gave no email address, so no account was made. */
    | "apple-no-address"
    /** Another account has this email. It is never joined to it by the address alone. */
    | "email-in-use"
    /** The passkey was not accepted. The server does not say why. */
    | "passkey-refused"
    /** The device could not keep the session. */
    | "device";

export interface Refused {
    kind: "refused";
    problem: SignInProblem;
    /** With "too-many-tries", when the server says how long. */
    retryAfterSeconds?: number;
    /** With "email-in-use": how that account signs in ("email", "google" or "github"). */
    way?: string;
}

export type SignInAnswer =
    | { kind: "signed-in"; grant: Grant }
    /** The password is right and a second step is needed. The token is good for that alone. */
    | {
          kind: "code-needed";
          pending: string;
          /** The account has a passkey, which does instead of the code. */
          passkey: boolean;
      }
    | Refused;

export type Provider = "google" | "github";

/** What Apple gave the app after the person agreed to sign in. */
export interface AppleProof {
    challengeId: string;
    identityToken: string;
    authorizationCode: string;
    /** Apple tells the app once, the first time. Empty after that. */
    name: string;
}

/** A person with no account yet. The server holds this sign-in while they read the terms. */
export interface AppleSignup {
    token: string;
    email: string;
}

export type AppleAnswer = SignInAnswer | { kind: "terms-needed"; signup: AppleSignup };

/** What a passkey has to sign, once and within minutes. Bytes are base64url, as the server's. */
export interface PasskeyRequest {
    challengeId: string;
    challenge: string;
    /** The website the passkey is for. */
    site: string;
    /** The passkeys to choose from. Empty: any of this website. */
    allowed: string[];
}

export interface PasskeyProof {
    id: string;
    clientData: string;
    authenticatorData: string;
    signature: string;
    userHandle: string;
}

/** What the browser sign-in ends with (`browser-sign-in.ts`). */
export interface BrowserCode {
    code: string;
    verifier: string;
    /** The address it came back to. The server takes the code only together with it. */
    returnTo: ReturnAddress;
}

export const APP_CLIENT_ID = "phone";
/** Where the browser comes back to when iOS or the server does not offer the one below. */
export const APP_REDIRECT_URI = "dev.genosai.app:/oauth";
/**
 * The same over https (MIP-4112): iOS gives it only to an app that the file of the website names, so
 * no other app can ask for a sign-in in the name of Genos.
 */
export const HTTPS_REDIRECT_URI = "https://genosai.dev/oauth/app/return";
export type ReturnAddress = typeof APP_REDIRECT_URI | typeof HTTPS_REDIRECT_URI;

const SESSION = "/api/v2/app/session";
const BROWSER = "/api/v2/oauth/app";

type Body = Record<string, unknown>;

export function createAppSession({ base, send }: { base: string; send: Transport }) {
    const accept = { Accept: "application/json" };

    /** Null when there is no answer. */
    async function post(path: string, body: Body): Promise<{ reply: Reply; body: Body } | null> {
        const reply = await send(`${base}${path}`, {
            method: "POST",
            headers: { ...accept, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        }).catch(() => null);
        return reply && read(reply);
    }

    async function read(reply: Reply): Promise<{ reply: Reply; body: Body }> {
        const answer = await reply.json().catch(() => null);
        return { reply, body: isObject(answer) ? answer : {} };
    }

    async function signIn(path: string, body: Body): Promise<SignInAnswer> {
        const answer = await post(path, body);
        if (!answer) return refused("offline");
        if (answer.reply.status !== 200) return refusal(answer.reply, answer.body);
        if (answer.body.mfa_required === true && typeof answer.body.mfa_token === "string") {
            const { mfa_token: pending, methods } = answer.body;
            const passkey = Array.isArray(methods) && methods.includes("passkey");
            return { kind: "code-needed", pending, passkey };
        }
        const grant = readGrant(answer.body);
        return grant ? { kind: "signed-in", grant } : refused("server");
    }

    async function appleAsk(path: string, body: Body): Promise<AppleAnswer> {
        const answer = await post(`${SESSION}/apple/${path}`, body);
        if (!answer) return refused("offline");
        const { reply, body: said } = answer;
        if (reply.status !== 200) {
            const why = refusal(reply, said);
            // The words for the browser's sign-in do not fit Apple's.
            return why.problem === "not-finished" ? refused("apple-failed") : why;
        }
        if (said.terms_required === true && typeof said.signup_token === "string") {
            const email = typeof said.email === "string" ? said.email : "";
            return { kind: "terms-needed", signup: { token: said.signup_token, email } };
        }
        const grant = readGrant(said);
        return grant ? { kind: "signed-in", grant } : refused("server");
    }

    const server: SessionServer = {
        async renew(renewalToken): Promise<RenewAnswer> {
            const answer = await post(`${SESSION}/renew/`, { renewal_token: renewalToken });
            if (!answer) return { kind: "unavailable" };
            const { reply, body } = answer;
            if (reply.status === 401 && body.error === "session_ended") return { kind: "ended" };
            const tokens = reply.status === 200 ? readTokens(body) : null;
            return tokens ? { kind: "renewed", tokens } : { kind: "unavailable" };
        },
        async end(renewalToken) {
            const answer = await post(`${SESSION}/end/`, { renewal_token: renewalToken });
            // A 404 or a page from something in between is not a sign-out.
            return answer?.reply.status === 200 && answer.body.ended === true
                ? "ended"
                : "unavailable";
        },
    };

    return {
        ...server,
        password: (email: string, password: string, humanCheck?: string) =>
            signIn(`${SESSION}/password/`, {
                email,
                password,
                ...(humanCheck ? { turnstile_token: humanCheck } : {}),
            }),
        /** `code` is one from the authenticator app, or a recovery code. */
        secondStep: (pending: string, code: string) =>
            signIn(`${SESSION}/mfa/`, { mfa_token: pending, code }),
        /** With `pending` it is the second step of that sign-in, else a sign-in of its own. */
        async passkeyRequest(pending?: string): Promise<PasskeyRequest | Refused> {
            const answer = await post(
                `${SESSION}/${pending ? "mfa/passkey" : "passkey"}/options/`,
                pending ? { mfa_token: pending } : {}
            );
            if (!answer) return refused("offline");
            if (answer.reply.status !== 200) return refusal(answer.reply, answer.body);
            return readPasskeyRequest(answer.body) ?? refused("server");
        },
        passkey: (challengeId: string, proof: PasskeyProof, pending?: string) =>
            signIn(`${SESSION}/${pending ? "mfa/passkey/" : "passkey/verify/"}`, {
                ...(pending ? { mfa_token: pending } : {}),
                challenge_id: challengeId,
                // As a browser writes it.
                credential: {
                    id: proof.id,
                    rawId: proof.id,
                    type: "public-key",
                    response: {
                        clientDataJSON: proof.clientData,
                        authenticatorData: proof.authenticatorData,
                        signature: proof.signature,
                        userHandle: proof.userHandle,
                    },
                    clientExtensionResults: {},
                },
            }),
        /**
         * Whether the browser sign-in can be used now, asked before a browser is opened: there
         * the person would only see an error page. With no code this signs nobody in.
         */
        async browserReady(): Promise<Refused | null> {
            const answer = await post(`${BROWSER}/exchange/`, { client_id: APP_CLIENT_ID });
            if (!answer) return refused("offline");
            if (answer.body.error === "invalid_grant") return null;
            if (answer.body.error === "invalid_client") return refused("not-ready");
            return refusal(answer.reply, answer.body);
        },
        /** Where the browser may come back to, for a phone that can take the https address. */
        async browserReturn(): Promise<ReturnAddress | Refused> {
            const url = `${base}${BROWSER}/return-address/`;
            const reply = await send(url, { method: "GET", headers: accept }).catch(() => null);
            if (!reply) return refused("offline");
            // A server from before this question.
            if (reply.status === 404) return APP_REDIRECT_URI;
            const { body } = await read(reply);
            if (reply.status !== 200) return refusal(reply, body);
            return body.phone === HTTPS_REDIRECT_URI ? HTTPS_REDIRECT_URI : APP_REDIRECT_URI;
        },
        /**
         * A nonce for one press of Sign in with Apple. Null when the server does not offer it,
         * or cannot be asked: the app then has no Apple button.
         */
        async appleNonce(): Promise<{ challengeId: string; nonce: string } | Refused> {
            const answer = await post(`${SESSION}/apple/nonce/`, {});
            if (!answer) return refused("offline");
            if (answer.reply.status !== 200) return refusal(answer.reply, answer.body);
            const { challenge_id, nonce } = answer.body;
            return typeof challenge_id === "string" && typeof nonce === "string"
                ? { challengeId: challenge_id, nonce }
                : refused("server");
        },
        apple: ({ challengeId, identityToken, authorizationCode, name }: AppleProof) =>
            appleAsk("", {
                challenge_id: challengeId,
                identity_token: identityToken,
                authorization_code: authorizationCode,
                ...(name ? { name } : {}),
            }),
        /** After the person agreed to the terms. */
        /** `language`: what the app shows, for the example content of the new team. */
        appleCreate: (signupToken: string, teamName: string, language?: string) =>
            appleAsk("create/", {
                signup_token: signupToken,
                accepted_terms: true,
                team_name: teamName,
                ...(language ? { language } : {}),
            }),
        browserStartUrl: (
            provider: Provider,
            request: { challenge: string; state: string; returnTo: ReturnAddress }
        ) =>
            `${base}${BROWSER}/${provider}/start/?` +
            Object.entries({
                client_id: APP_CLIENT_ID,
                redirect_uri: request.returnTo,
                code_challenge: request.challenge,
                code_challenge_method: "S256",
                state: request.state,
            })
                .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
                .join("&"),
        browserExchange: ({ code, verifier, returnTo }: BrowserCode) =>
            signIn(`${BROWSER}/exchange/`, {
                client_id: APP_CLIENT_ID,
                redirect_uri: returnTo,
                code,
                code_verifier: verifier,
            }),
    };
}

export type AppSessionServer = ReturnType<typeof createAppSession>;

export const refused = (problem: SignInProblem): Refused => ({ kind: "refused", problem });

function refusal(reply: Reply, body: Body): Refused {
    const { status } = reply;
    // The routes are older and newer ones, and name the reason under one of three keys.
    const reasons = [body.code, body.error, body.detail];
    const says = (reason: string) => reasons.includes(reason);
    if (status === 429) {
        const wait = Number(body.retry_after ?? reply.header?.("Retry-After"));
        return Number.isFinite(wait) && wait > 0
            ? { ...refused("too-many-tries"), retryAfterSeconds: wait }
            : refused("too-many-tries");
    }
    if (says("human_check_failed")) return refused("human-check");
    if (says("email_not_verified")) return refused("email-not-verified");
    if (says("mfa_token_invalid")) return refused("expired");
    if (says("invalid_code")) return refused("wrong-code");
    // The second one: the account's last passkey was removed since the password.
    if (says("passkey_not_accepted") || says("passkey_unavailable_for_account")) {
        return refused("passkey-refused");
    }
    if (says("mfa_password_only")) return refused("two-step-needed");
    if (says("account_inactive")) return refused("suspended");
    if (says("apple_unavailable")) return refused("apple-unavailable");
    if (says("email_in_use")) {
        const way = typeof body.primary === "string" ? body.primary : undefined;
        return { ...refused("email-in-use"), ...(way && { way }) };
    }
    // Before "invalid_grant", which the same answer carries for older apps.
    if (says("email_missing")) return refused("apple-no-address");
    if (says("invalid_grant")) return refused("not-finished");
    if (status === 401) return refused("credentials");
    if (status === 404) return refused("not-ready");
    return refused("server");
}

const isObject = (value: unknown): value is Body =>
    typeof value === "object" && value !== null && !Array.isArray(value);

function readPasskeyRequest({ challenge_id, publicKey }: Body): PasskeyRequest | null {
    if (typeof challenge_id !== "string" || !isObject(publicKey)) return null;
    const { challenge, rpId, allowCredentials } = publicKey;
    if (typeof challenge !== "string" || typeof rpId !== "string") return null;
    const allowed = (Array.isArray(allowCredentials) ? allowCredentials : [])
        .map((one: unknown) => (isObject(one) ? one.id : null))
        .filter((id) => typeof id === "string");
    return { challengeId: challenge_id, challenge, site: rpId, allowed };
}

function readTokens(body: Body): Tokens | null {
    const { access, expires_in, renewal_token } = body;
    return typeof access === "string" &&
        access &&
        typeof expires_in === "number" &&
        typeof renewal_token === "string" &&
        renewal_token
        ? { accessToken: access, expiresIn: expires_in, renewalToken: renewal_token }
        : null;
}

function readGrant(body: Body): Grant | null {
    const tokens = readTokens(body);
    const account = isObject(body.account) ? readAccount(body.account) : null;
    return tokens && account ? { ...tokens, account } : null;
}

function readAccount({ user_id, name, email, team_id }: Body): Account | null {
    return typeof user_id === "string" && user_id
        ? {
              userId: user_id,
              teamId: typeof team_id === "string" && team_id ? team_id : null,
              name: typeof name === "string" ? name : "",
              email: typeof email === "string" ? email : "",
          }
        : null;
}
