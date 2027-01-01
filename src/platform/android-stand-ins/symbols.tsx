import * as real from "expo-symbols";
import { useWindowDimensions } from "react-native";

import { ANDROID_SYMBOLS } from "@/theme/android-symbols";

// Ours wins over the library's, which is what the rule warns of.
// eslint-disable-next-line import/export
export * from "expo-symbols";

/**
 * `expo-symbols` on Android: `metro.config.js` gives this to every screen in its place. An Apple
 * name draws nothing there, so it is said in Material's words first.
 */
// eslint-disable-next-line import/export
export function SymbolView({ name, size = 24, style, ...props }: real.SymbolViewProps) {
    // The library draws a symbol as a letter, which grows with the person's text size while its
    // box does not, and is cut off. An Apple symbol keeps its size; so does this one.
    const { fontScale } = useWindowDimensions();
    const android =
        typeof name === "string"
            ? ANDROID_SYMBOLS[name]
            : (name.android ?? (name.ios && ANDROID_SYMBOLS[name.ios]));
    return (
        <real.SymbolView
            {...props}
            name={{ android }}
            size={size / fontScale}
            style={[{ width: size, height: size }, style]}
        />
    );
}
