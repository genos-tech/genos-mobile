/** The same colors for the system's own bars. */
import { DarkTheme, DefaultTheme } from "expo-router";
import { Platform } from "react-native";

import { palette } from "./colors";

export function navigationTheme(scheme: "light" | "dark") {
    const base = scheme === "dark" ? DarkTheme : DefaultTheme;
    // Android is not designed yet and keeps the system's look.
    if (Platform.OS === "android") return base;
    const p = palette[scheme];
    return {
        ...base,
        colors: {
            ...base.colors,
            primary: p.accentText,
            background: p.background,
            card: p.background,
            text: p.text,
            border: p.separator,
            notification: p.accent,
        },
    };
}
