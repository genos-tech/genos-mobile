import * as real from "expo-symbols";

import { ANDROID_SYMBOLS } from "@/theme/android-symbols";

// Ours wins over the library's, which is what the rule warns of.
// eslint-disable-next-line import/export
export * from "expo-symbols";

/**
 * `expo-symbols` on Android: `metro.config.js` gives this to every screen in its place. An Apple
 * name draws nothing there, so it is said in Material's words first.
 */
// eslint-disable-next-line import/export
export function SymbolView({ name, ...props }: real.SymbolViewProps) {
    const android =
        typeof name === "string"
            ? ANDROID_SYMBOLS[name]
            : (name.android ?? (name.ios && ANDROID_SYMBOLS[name.ios]));
    return <real.SymbolView {...props} name={{ android }} />;
}
