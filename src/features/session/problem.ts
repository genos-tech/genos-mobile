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
    device: "device",
};

export function problemText(t: Messages, { problem, retryAfterSeconds }: Refused): string {
    if (problem === "too-many-tries" && retryAfterSeconds) {
        return format(t.signInProblem.tooManyTriesFor, {
            minutes: Math.ceil(retryAfterSeconds / 60),
        });
    }
    return t.signInProblem[TEXTS[problem]];
}
