/**
 * The system's browser. Signing in uses the system's sign-in window: the app cannot see what is
 * typed there, and only the app that opened it gets the answer.
 */
import * as Crypto from "expo-crypto";
import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { APP_REDIRECT_URI } from "@shared/app-session";
import type { Randomness } from "@shared/browser-sign-in";
import { pageUrl } from "@shared/web-part";

export const random: Randomness = {
    hex: (bytes) =>
        [...Crypto.getRandomBytes(bytes)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    sha256: (text) =>
        Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
            encoding: Crypto.CryptoEncoding.BASE64,
        }),
};

/** The address the browser came back with, or null when the person closed it. */
export async function signInWindow(url: string): Promise<string | null> {
    const result = await WebBrowser.openAuthSessionAsync(url, APP_REDIRECT_URI);
    return result.type === "success" ? result.url : null;
}

/** A page of the Genos website, in the browser and outside the app. */
export const openWebsite = (path: string) => Linking.openURL(pageUrl(path));
