/** The ways to sign in. Each answers once it is done, and leaves its result in `flow`. */
import { appleSheet, canSignInWithApple } from "@/platform/apple-sign-in";
import { log } from "@/platform/log";
import { random, signInWindow } from "@/platform/browser";
import { type Provider, type Refused, refused, type SignInAnswer } from "@shared/app-session";
import { startAttempt } from "@shared/browser-sign-in";

import { flow } from "./flow";
import { appSession, session } from "./session";
import { testGrant } from "./test-session";

/** Null when the person is signed in or goes on to the second step. */
async function finish(answer: SignInAnswer, toConfirm = false): Promise<Refused | null> {
    if (answer.kind === "refused") return answer;
    if (answer.kind === "code-needed") {
        flow.set({ pending: answer.pending, refused: null });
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

export async function signInWithCode(code: string): Promise<Refused | null> {
    const { pending } = flow.get();
    if (!appSession || !pending) return refused("expired");
    const answer = await appSession.secondStep(pending, code);
    if (flow.get().pending === pending) return finish(answer);
    // The person went back meanwhile, so this sign-in is not wanted any more.
    if (answer.kind === "signed-in") await appSession.end(answer.grant.renewalToken);
    return null;
}

export async function signInWithBrowser(provider: Provider): Promise<Refused | null> {
    if (!appSession) return refused("not-ready");
    const notReady = await appSession.browserReady();
    if (notReady) return notReady;
    let address: string | null;
    const attempt = await startAttempt(random);
    try {
        address = await signInWindow(appSession.browserStartUrl(provider, attempt));
    } catch (error) {
        log.error("session.browser_failed", { name: (error as Error).name });
        address = null;
    }
    const code = address ? attempt.read(address) : null;
    if (!code) return refused("not-finished");
    return finish(await appSession.browserExchange(code), true);
}

/** Asked when the sign-in screen opens: the button is there only if this phone and server can. */
export async function findApple(): Promise<void> {
    if (!appSession || !(await canSignInWithApple())) return;
    // Only ever turned on: a try that did not get through must not take the button away.
    if ("nonce" in (await appSession.appleNonce())) flow.set({ apple: true });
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
export async function createAppleAccount(workspaceName: string): Promise<void> {
    const { signup } = flow.get();
    if (!appSession || !signup) return;
    flow.set({ refused: null });
    const answer = await appSession.appleCreate(signup.token, workspaceName);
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
