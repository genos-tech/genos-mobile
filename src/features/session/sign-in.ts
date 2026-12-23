/** The ways to sign in. Each answers once it is done, and leaves its result in `flow`. */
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
    flow.set({ pending: null, refused: null });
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

/** Development builds only. */
export const signInForTest = () => finish({ kind: "signed-in", grant: testGrant() });
