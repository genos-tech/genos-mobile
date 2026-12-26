/** The same colors for the system's own bars. */
import { DarkTheme, DefaultTheme } from "expo-router";
import { Platform } from "react-native";

import { colors, palette } from "./colors";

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

/**
 * For a screen whose content must begin below the bar. The system's clear bar lies over the content
 * and leaves the room to the scroll view, which goes wrong when the keyboard comes up with the
 * screen, and in a list that is upside down.
 */
export const solidBar = {
    headerTransparent: false,
    scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" },
} as const;

/** The same on a sheet, whose ground is lighter than a screen's in the dark. */
export const sheetBar = { ...solidBar, headerStyle: { backgroundColor: colors.raised } } as const;

/**
 * For a screen with rows that are swiped. From iOS 26 on, a swipe anywhere goes back; here it does
 * so from the edge only, as in the system's own lists.
 */
export const edgeBack = { fullScreenGestureEnabled: false } as const;
