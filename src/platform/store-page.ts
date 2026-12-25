/** Where this app is updated: its page in the store, set at build time. */
import { Linking } from "react-native";

const PAGE =
    /^https:\/\/(apps\.apple\.com|testflight\.apple\.com|play\.google\.com)\/[\w./?=&-]+$/;

const value = process.env.EXPO_PUBLIC_STORE_PAGE;

/** Null in a build that names none. */
export const storePage = value && PAGE.test(value) ? value : null;

/** Rejects when the system could not open it. */
export async function openStore(): Promise<void> {
    if (storePage) await Linking.openURL(storePage);
}
