/**
 * Signing in through the system's browser (OAuth for native apps, RFC 8252, with PKCE). The app
 * keeps a secret, sends its hash with the browser, and gets back a code that works once and only
 * together with the secret.
 */
import { APP_REDIRECT_URI, type BrowserCode } from "./app-session";

export interface Randomness {
    /** Random bytes as hexadecimal text. */
    hex(bytes: number): string;
    /** SHA-256 of ASCII text, in standard base64. */
    sha256(text: string): Promise<string>;
}

export interface BrowserAttempt {
    challenge: string;
    state: string;
    /**
     * Reads the address the browser came back with. Null when it is not the answer to this
     * attempt, or says that the person cancelled. An attempt reads one answer.
     */
    read(address: string): BrowserCode | null;
}

const CODE = /^[A-Za-z0-9_-]{43}$/;

export async function startAttempt(random: Randomness): Promise<BrowserAttempt> {
    const verifier = random.hex(32);
    const state = random.hex(32);
    const hash = await random.sha256(verifier);
    let used = false;
    return {
        challenge: hash.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
        state,
        read(address) {
            if (used) return null;
            used = true;
            const values = readAddress(address);
            // The state is looked at before the code.
            if (!values || values.state !== state || !CODE.test(values.code ?? "")) return null;
            return { code: values.code!, verifier };
        },
    };
}

/** The values of our own return address, or null for any other address or a repeated name. */
function readAddress(address: string): Record<string, string> | null {
    const start = `${APP_REDIRECT_URI}?`;
    if (!address.startsWith(start)) return null;
    const values: Record<string, string> = Object.create(null);
    for (const part of address.slice(start.length).split("#", 1)[0]!.split("&")) {
        const [name = "", value = ""] = part.split("=", 2);
        if (name in values) return null;
        values[name] = value;
    }
    return values;
}
