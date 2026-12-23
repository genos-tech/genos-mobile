/**
 * The colors of the phone app, one accent (Genos purple); the others only carry meaning. The
 * light and dark values are the decided design; change them here and nowhere else.
 */
import { Color } from "expo-router";
import { DynamicColorIOS, Platform, type ColorValue } from "react-native";

const light = {
    background: "#ffffff",
    grouped: "#f6f4f9",
    surface: "#ffffff",
    raised: "#ffffff",
    fill: "#f0eef4",
    fill2: "#e6e3ec",
    text: "#1f1c24",
    textSecondary: "#5e5a66",
    textTertiary: "#6b6772",
    separator: "rgba(32,28,38,0.12)",
    accent: "#7c3aed",
    onAccent: "#ffffff",
    accentText: "#7c3aed",
    selectedTab: "#7c3aed",
    accentSubtle: "rgba(124,58,237,0.1)",
    danger: "#b91c1c",
    ok: "#166534",
    warn: "#92400e",
    info: "#1d4ed8",
    online: "#15803d",
};

export type ColorName = keyof typeof light;

export const palette: Record<"light" | "dark", Record<ColorName, string>> = {
    light,
    dark: {
        background: "#0d0b11",
        grouped: "#0d0b11",
        surface: "#1b181f",
        raised: "#25222a",
        fill: "#25222a",
        fill2: "#332f39",
        text: "#f6f4f9",
        textSecondary: "#b4b1b9",
        textTertiary: "#a09da6",
        separator: "rgba(250,249,252,0.13)",
        accent: "#7c3aed",
        onAccent: "#ffffff",
        accentText: "#a78bfa",
        selectedTab: "#c4b5fd",
        accentSubtle: "rgba(124,58,237,0.24)",
        danger: "#f87171",
        ok: "#4ade80",
        warn: "#fbbf24",
        info: "#60a5fa",
        online: "#22c55e",
    },
};

/** PLACEHOLDER for Android, which is not designed yet: the system's own colors. */
const android: Partial<Record<ColorName, ColorValue>> =
    Platform.OS === "android"
        ? {
              background: Color.android.dynamic.surface,
              surface: Color.android.dynamic.surfaceVariant,
              text: Color.android.dynamic.onSurface,
              textSecondary: Color.android.dynamic.onSurfaceVariant,
              separator: Color.android.dynamic.outlineVariant,
              accentText: Color.android.dynamic.primary,
          }
        : {};

const adaptive = (name: ColorName): ColorValue =>
    Platform.OS === "ios"
        ? DynamicColorIOS({ light: palette.light[name], dark: palette.dark[name] })
        : (android[name] ?? palette.light[name]);

/** Follow light and dark by themselves. */
export const colors = Object.fromEntries(
    (Object.keys(light) as ColorName[]).map((name) => [name, adaptive(name)])
) as Record<ColorName, ColorValue>;
