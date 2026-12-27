/**
 * The system's browser. Signing in uses the system's sign-in window: the app cannot see what is
 * typed there, and only the app that opened it gets the answer.
 */
import * as Crypto from "expo-crypto";
import { Linking, Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { HTTPS_REDIRECT_URI, type ReturnAddress } from "@shared/app-session";
import type { Randomness } from "@shared/browser-sign-in";
import { pageUrl } from "@shared/web-part";

import { passkeySite } from "./passkey";

export const random: Randomness = {
    hex: (bytes) =>
        [...Crypto.getRandomBytes(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    sha256: (text) =>
        Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
            encoding: Crypto.CryptoEncoding.BASE64,
        }),
};

/**
 * Whether iOS can give this app an https address of the website: from iOS 17.4, in a build that is
 * linked to the website. That is the same link as for passkeys (`app.config.ts`).
 */
export function canReturnOverHttps(): boolean {
    const linked = HTTPS_REDIRECT_URI.startsWith(`https://${passkeySite}/`);
    if (Platform.OS !== "ios" || !linked) return false;
    const [major = 0, minor = 0] = String(Platform.Version).split(".").map(Number);
    return major > 17 || (major === 17 && minor >= 4);
}

/**
 * The address the browser came back with, or null when the person closed it. Rejects when it could
 * not open.
 */
export async function signInWindow(url: string, returnTo: ReturnAddress): Promise<string | null> {
    const result = await WebBrowser.openAuthSessionAsync(url, returnTo, {
        preferUniversalLinks: returnTo === HTTPS_REDIRECT_URI,
    });
    if (result.type === "success") return result.url;
    // iOS does not take this app for one of the website, and says so as if the window was closed.
    // Only the text tells them apart: it names the website, in every language.
    const { error } = result as { error?: string | null };
    if (returnTo === HTTPS_REDIRECT_URI && passkeySite && error?.includes(passkeySite)) {
        throw new Error("not-linked");
    }
    return null;
}

/** A page of the Genos website, in the browser and outside the app. */
export const openWebsite = (path: string) => Linking.openURL(pageUrl(path));
