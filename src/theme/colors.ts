/**
 * The colors of the phone app, one accent (Genos purple); the others only carry meaning. The
 * light and dark values are in `palette.ts`.
 */
import { DynamicColorIOS, Platform, PlatformColor, type ColorValue } from "react-native";

import { palette, type ColorName } from "./palette";

export { palette, type ColorName };

const { light } = palette;

/**
 * The light that runs across an outline while a screen is on its way. It is part of a gradient,
 * which takes no color that follows the system by itself.
 */
export const sweepLight = {
    light: "rgba(124,58,237,0.16)",
    dark: "rgba(167,139,250,0.22)",
} as const;

/**
 * The colors a person can give words, by the names the web editor keeps. The light ones are the
 * web's own; the dark ones are lifted so that they can be read on a dark ground.
 */
export const editorColors = [
    "gray",
    "brown",
    "red",
    "orange",
    "yellow",
    "green",
    "blue",
    "purple",
    "pink",
] as const;

export type EditorColor = (typeof editorColors)[number];

export const wordColors: Record<"light" | "dark", Record<EditorColor, string>> = {
    light: {
        gray: "#9b9a97",
        brown: "#64473a",
        red: "#e03e3e",
        orange: "#d9730d",
        yellow: "#dfab01",
        green: "#4d6461",
        blue: "#0b6e99",
        purple: "#6940a5",
        pink: "#ad1a72",
    },
    dark: {
        gray: "#a8a6a3",
        brown: "#c09a85",
        red: "#ff6b6b",
        orange: "#f0943c",
        yellow: "#e5b93c",
        green: "#7fb5ab",
        blue: "#4db1e0",
        purple: "#a98be0",
        pink: "#e86ab5",
    },
};

export const highlightColors: Record<"light" | "dark", Record<EditorColor, string>> = {
    light: {
        gray: "#ebeced",
        brown: "#e9e5e3",
        red: "#fbe4e4",
        orange: "#f6e9d9",
        yellow: "#fbf3db",
        green: "#ddedea",
        blue: "#ddebf1",
        purple: "#eae4f2",
        pink: "#f4dfeb",
    },
    dark: {
        gray: "#3a393c",
        brown: "#4a3a33",
        red: "#5a2b2b",
        orange: "#5a3d22",
        yellow: "#524519",
        green: "#27443f",
        blue: "#1f3f52",
        purple: "#3b3052",
        pink: "#52283f",
    },
};

/** A color of words or of their ground that follows the system. Nothing for a name of no color. */
export function editorColor(
    values: typeof wordColors,
    name: string | undefined
): ColorValue | undefined {
    if (!name || !(editorColors as readonly string[]).includes(name)) return undefined;
    const color = name as EditorColor;
    return Platform.OS === "ios"
        ? DynamicColorIOS({ light: values.light[color], dark: values.dark[color] })
        : values.light[color];
}

/** With Increase Contrast on, these take the next stronger color of the same palette. */
const stronger: Partial<Record<ColorName, ColorName>> = {
    textSecondary: "text",
    textTertiary: "textSecondary",
    separator: "textTertiary",
    fieldLine: "textTertiary",
    flag: "warn",
};

const ios = (name: ColorName): ColorValue =>
    DynamicColorIOS({
        light: palette.light[name],
        dark: palette.dark[name],
        highContrastLight: palette.light[stronger[name] ?? name],
        highContrastDark: palette.dark[stronger[name] ?? name],
    });

const names = Object.keys(light) as ColorName[];

/** On Android a color of the app's resources, which has a light and a night value. */
const android = (name: ColorName): ColorValue =>
    PlatformColor(`@color/genos_${name.toLowerCase()}`);

/** Follow light and dark by themselves. */
export const colors: Record<ColorName, ColorValue> = Object.fromEntries(
    names.map((name) => [
        name,
        Platform.OS === "ios"
            ? ios(name)
            : Platform.OS === "android"
              ? android(name)
              : light[name],
    ])
) as Record<ColorName, ColorValue>;

/** Colors that are data, the web app's, the same in light and dark: a dot for each effort. */
export const EFFORT_DOTS = {
    Minimal: "#9ca3af",
    Low: "#34d399",
    Moderate: "#3b82f6",
    High: "#f59e0b",
    Extensive: "#ef4444",
} as const;

/** Some of the colors that people give their tags, for the invented ones in the pictures. */
export const TEST_TAGS = ["#3b82f6", "#f59e0b", "#22c55e"] as const;

/** What a tag of the to-dos has without a color of its own, as on the web. */
export const PLAIN_TAG = "#808080";
/** A tick on a tag color, by the text color the tag is kept with. */
export const TICK = { black: "#000000", white: "#ffffff" } as const;

/** The web app's "Ready" status, which a project gets without a color of its own. */
export const READY_STATUS = "#8b5cf6";
