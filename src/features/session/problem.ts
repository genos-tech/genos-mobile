import type { Messages } from "@/i18n";
import type { Refused, SignInProblem } from "@shared/app-session";
import { format } from "@shared/format";

const TEXTS: Record<SignInProblem, keyof Messages["signInProblem"]> = {
    credentials: "credentials",
    "email-not-verified": "emailNotVerified",
    "human-check": "humanCheck",
    "wrong-code": "wrongCode",
    expired: "expired",
    "too-many-tries": "tooManyTries",
    "two-step-needed": "twoStepNeeded",
    suspended: "suspended",
    "not-finished": "notFinished",
    offline: "offline",
    "not-ready": "notReady",
    server: "server",
    "apple-failed": "appleFailed",
    "apple-unavailable": "appleUnavailable",
    "apple-no-address": "appleNoAddress",
    "email-in-use": "emailInUse",
    "passkey-refused": "passkeyRefused",
    device: "device",
};

const IN_USE: Record<string, keyof Messages["signInProblem"]> = {
    email: "emailInUsePassword",
    google: "emailInUseGoogle",
    github: "emailInUseGitHub",
};

export function problemText(t: Messages, { problem, retryAfterSeconds, way }: Refused): string {
    if (problem === "email-in-use" && way && IN_USE[way]) return t.signInProblem[IN_USE[way]];
    if (problem === "too-many-tries" && retryAfterSeconds) {
        return format(t.signInProblem.tooManyTriesFor, {
            minutes: Math.ceil(retryAfterSeconds / 60),
        });
    }
    return t.signInProblem[TEXTS[problem]];
}
