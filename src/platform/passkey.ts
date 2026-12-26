/** Passkeys of genosai.dev, by the app's own native part in `modules/genos-passkey`. */
import { requireOptionalNativeModule } from "expo";

import type { PasskeyProof, PasskeyRequest } from "@shared/app-session";

interface Native {
    site(): string | null;
    ask(site: string, challenge: string, allowed: string[]): Promise<Record<string, string>>;
    close(): Promise<void>;
}

// Null where there is none: Android, for now.
const native = requireOptionalNativeModule<Native>("GenosPasskey");

/** The website this build may use the passkeys of, or null (`app.config.ts`). */
export const passkeySite: string | null = native?.site() ?? null;

/** The server writes bytes as base64url, and Swift reads standard base64. */
const toBase64 = (text: string) =>
    text
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(text.length / 4) * 4, "=");
const toBase64Url = (text = "") => text.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Opens the sheet of iOS. Null when it was closed. Rejects when iOS could not finish. */
export async function passkeySheet(request: PasskeyRequest): Promise<PasskeyProof | null> {
    if (!native) throw new Error("no-passkeys");
    const answer = await native.ask(
        request.site,
        toBase64(request.challenge),
        request.allowed.map(toBase64)
    );
    if (answer.outcome === "closed") return null;
    if (answer.outcome !== "signed") throw new Error(`passkey-${answer.reason}`);
    return {
        id: toBase64Url(answer.id),
        clientData: toBase64Url(answer.clientData),
        authenticatorData: toBase64Url(answer.authenticatorData),
        signature: toBase64Url(answer.signature),
        userHandle: toBase64Url(answer.userHandle),
    };
}

export const closePasskeySheet = () => void native?.close();
