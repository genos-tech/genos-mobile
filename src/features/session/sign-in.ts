/** The ways to sign in. Each answers once it is done, and leaves its result in `flow`. */
import { appleSheet, canSignInWithApple } from "@/platform/apple-sign-in";
import { log } from "@/platform/log";
import { canReturnOverHttps, random, signInWindow } from "@/platform/browser";
import { passkeySheet, passkeySite } from "@/platform/passkey";
import {
    APP_REDIRECT_URI,
    type BrowserCode,
    HTTPS_REDIRECT_URI,
    type Provider,
    type Refused,
    refused,
    type ReturnAddress,
    type SignInAnswer,
} from "@shared/app-session";
import { startAttempt } from "@shared/browser-sign-in";

import { flow } from "./flow";
import { appSession, session } from "./session";
import { testGrant } from "./test-session";

/** Null when the person is signed in or goes on to the second step. */
async function finish(answer: SignInAnswer, toConfirm = false): Promise<Refused | null> {
    if (answer.kind === "refused") return answer;
    if (answer.kind === "code-needed") {
        const passkeyStep = answer.passkey && passkeySite !== null;
        flow.set({ pending: answer.pending, passkeyStep, refused: null });
        return null;
    }
    const { account, ...tokens } = answer.grant;
    try {
        await session.start({
            ...tokens,
            account: toConfirm ? { ...account, toConfirm } : account,
        });
    } catch (error) {
        log.error("session.start_failed", { name: (error as Error).name });
        return refused("device");
    }
    flow.set({ pending: null, refused: null, signup: null });
    return null;
}

export async function signInWithPassword(
    email: string,
    password: string,
    humanCheck?: string
): Promise<Refused | null> {
    if (!appSession) return refused("not-ready");
    return finish(await appSession.password(email, password, humanCheck));
}

type Session = NonNullable<typeof appSession>;

async function secondStep(
    prove: (server: Session, pending: string) => Promise<SignInAnswer | null>
): Promise<Refused | null> {
    const { pending } = flow.get();
    if (!appSession || !pending) return refused("expired");
    const answer = await prove(appSession, pending);
    if (!answer) return null;
    if (flow.get().pending === pending) return finish(answer);
    // The person went back meanwhile, so this sign-in is not wanted any more.
    if (answer.kind === "signed-in") await appSession.end(answer.grant.renewalToken);
    return null;
}

export const signInWithCode = (code: string) =>
    secondStep((server, pending) => server.secondStep(pending, code));

/** Null when the person closed the sheet of iOS, or went back before it opened. */
async function provePasskey(server: Session, pending?: string): Promise<SignInAnswer | null> {
    const request = await server.passkeyRequest(pending);
    // Switched off since the button was shown: the other ways are still there.
    if (!("challenge" in request)) {
        return request.problem === "not-ready" ? refused("passkey-refused") : request;
    }
    if (pending && flow.get().pending !== pending) return null;
    let proof;
    try {
        proof = await passkeySheet(request);
    } catch (error) {
        log.error("session.passkey_failed", { reason: (error as Error).message });
        return refused("passkey-refused");
    }
    return proof && server.passkey(request.challengeId, proof, pending);
}

export async function signInWithPasskey(): Promise<Refused | null> {
    if (!appSession) return refused("not-ready");
    const answer = await provePasskey(appSession);
    return answer && finish(answer);
}

export const confirmWithPasskey = () => secondStep(provePasskey);

/** After iOS refused the https return once, the app uses its own address until it starts again. */
let httpsRefused = false;

/** Null when the window was closed, or its answer was not for this attempt. Rejects as the window. */
async function askBrowser(
    server: Session,
    provider: Provider,
    returnTo: ReturnAddress
): Promise<BrowserCode | null> {
    const attempt = await startAttempt(random, returnTo);
    const address = await signInWindow(server.browserStartUrl(provider, attempt), returnTo);
    return address ? attempt.read(address) : null;
}

export async function signInWithBrowser(provider: Provider): Promise<Refused | null> {
    if (!appSession) return refused("not-ready");
    const wayBack: Promise<ReturnAddress | Refused> =
        !httpsRefused && canReturnOverHttps()
            ? appSession.browserReturn()
            : Promise.resolve(APP_REDIRECT_URI);
    const [notReady, returnTo] = await Promise.all([appSession.browserReady(), wayBack]);
    if (notReady) return notReady;
    if (typeof returnTo === "object") return returnTo;
    const failed = (error: unknown) => {
        log.error("session.browser_failed", {
            name: (error as Error).name,
            https: returnTo === HTTPS_REDIRECT_URI,
        });
        return null;
    };
    let code: BrowserCode | null;
    try {
        code = await askBrowser(appSession, provider, returnTo);
    } catch (error) {
        code = failed(error);
        if (returnTo === HTTPS_REDIRECT_URI) {
            httpsRefused = true;
            code = await askBrowser(appSession, provider, APP_REDIRECT_URI).catch(failed);
        }
    }
    if (!code) return refused("not-finished");
    return finish(await appSession.browserExchange(code), true);
}

/**
 * Asked when the sign-in screen opens: a button is there only if this phone and the server can.
 * Both at once, so that the buttons below them move one time at most.
 */
export async function findWays(): Promise<void> {
    const [apple, passkey] = await Promise.all([offersApple(), offersPasskeys()]);
    // Only ever turned on: a try that did not get through must not take a button away.
    if (apple || passkey) flow.set({ ...(apple && { apple }), ...(passkey && { passkey }) });
}

async function offersApple(): Promise<boolean> {
    if (!appSession || !(await canSignInWithApple())) return false;
    return "nonce" in (await appSession.appleNonce());
}

async function offersPasskeys(): Promise<boolean> {
    if (!appSession || !passkeySite) return false;
    const request = await appSession.passkeyRequest();
    // Passkeys of another website, such as a test server's, iOS would refuse.
    return "site" in request && request.site === passkeySite;
}

/** Apple tells a name the first time only, and a person may go back from the terms. */
const toldNames = new Map<string, string>();

/** Null also when the person closed Apple's sheet, or goes on to the terms. */
export async function signInWithApple(): Promise<Refused | null> {
    if (!appSession) return refused("not-ready");
    const nonce = await appSession.appleNonce();
    if (!("nonce" in nonce)) return nonce;
    let proof;
    try {
        proof = await appleSheet(nonce.nonce);
    } catch (error) {
        log.error("session.apple_failed", { name: (error as Error).name });
        return refused("apple-failed");
    }
    if (!proof) return null;
    const answer = await appSession.apple({ challengeId: nonce.challengeId, ...proof });
    if (answer.kind === "terms-needed") {
        const { email } = answer.signup;
        if (proof.name) toldNames.set(email, proof.name);
        const name = proof.name || (toldNames.get(email) ?? "");
        flow.set({ signup: { ...answer.signup, name }, refused: null });
        return null;
    }
    return finish(answer);
}

/** The person agreed to the terms. What went wrong is left in `flow`. */
export async function createAppleAccount(workspaceName: string, language?: string): Promise<void> {
    const { signup } = flow.get();
    if (!appSession || !signup) return;
    flow.set({ refused: null });
    const answer = await appSession.appleCreate(signup.token, workspaceName, language);
    // The person went back meanwhile, so this account is not wanted any more.
    if (flow.get().signup !== signup) {
        if (answer.kind === "signed-in") await appSession.end(answer.grant.renewalToken);
        return;
    }
    const problem =
        answer.kind === "terms-needed" ? refused("apple-failed") : await finish(answer);
    if (!problem) return;
    // The server holds a sign-in for a short time only: then it starts over at Apple's button.
    const over = problem.problem === "apple-failed" || problem.problem === "email-in-use";
    flow.set({ refused: problem, ...(over && { signup: null }) });
}

/** Development builds only. */
export const signInForTest = () => finish({ kind: "signed-in", grant: testGrant() });
