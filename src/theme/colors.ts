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
    /**
     * `fill` as a tint, for code in the message field: its library draws an opaque ground at 40%,
     * which all but hides it.
     */
    fieldFill: "rgba(105,85,145,0.1)",
    /** On a raised sheet, where `fill` could not be seen in the dark. */
    sheetFill: "#f0eef4",
    /** The chosen part of a control on `sheetFill`. */
    segment: "#ffffff",
    /** `raised`, over the system's glass, where the rows behind it made its words hard to read. */
    onGlass: "rgba(255,255,255,0.82)",
    /** Over the chat while one message is held. The chat stays to be seen behind it. */
    scrim: "rgba(32,28,38,0.34)",
    text: "#1f1c24",
    textSecondary: "#5e5a66",
    textTertiary: "#6b6772",
    separator: "rgba(32,28,38,0.12)",
    /** Around a card to write in. Its ground says enough, but not with Increase Contrast on. */
    fieldLine: "rgba(32,28,38,0)",
    accent: "#7c3aed",
    onAccent: "#ffffff",
    accentText: "#7c3aed",
    /** The ground of what is chosen in a control of the system, which writes on it in white. */
    pick: "#7c3aed",
    /** The words of the main button of a bar while it cannot be used. */
    disabledTitle: "#ffffff",
    selectedTab: "#7c3aed",
    accentSubtle: "rgba(124,58,237,0.1)",
    danger: "#b91c1c",
    /** The ground of the one button that takes something away for good; white stands on it. */
    dangerFill: "#dc2626",
    ok: "#166534",
    warn: "#92400e",
    /** The flag of a message, which is a symbol: too light for words. */
    flag: "#c96a04",
    info: "#1d4ed8",
    online: "#15803d",
    /** Finished, but not done: the brown of the web app's "Rejected". */
    rejected: "#6d4c41",
    /** The grounds of a status that is written on its own color. */
    dangerSubtle: "rgba(239,68,68,0.1)",
    okSubtle: "rgba(34,197,94,0.12)",
    warnSubtle: "rgba(245,158,11,0.13)",
    infoSubtle: "rgba(59,130,246,0.1)",
    rejectedSubtle: "rgba(141,110,99,0.14)",
};

export type ColorName = keyof typeof light;

/**
 * The light that runs across an outline while a screen is on its way. It is part of a gradient,
 * which takes no color that follows the system by itself.
 */
export const sweepLight = {
    light: "rgba(124,58,237,0.16)",
    dark: "rgba(167,139,250,0.22)",
} as const;

export const palette: Record<"light" | "dark", Record<ColorName, string>> = {
    light,
    dark: {
        background: "#0d0b11",
        grouped: "#0d0b11",
        surface: "#1b181f",
        raised: "#25222a",
        fill: "#25222a",
        fill2: "#332f39",
        fieldFill: "rgba(213,203,225,0.12)",
        sheetFill: "#332f39",
        segment: "#5a5563",
        onGlass: "rgba(37,34,42,0.82)",
        scrim: "rgba(0,0,0,0.62)",
        text: "#f6f4f9",
        textSecondary: "#b4b1b9",
        textTertiary: "#a09da6",
        separator: "rgba(250,249,252,0.13)",
        fieldLine: "rgba(250,249,252,0)",
        accent: "#7c3aed",
        onAccent: "#ffffff",
        accentText: "#a78bfa",
        pick: "#8b5cf6",
        disabledTitle: "#8f8b97",
        selectedTab: "#c4b5fd",
        accentSubtle: "rgba(124,58,237,0.24)",
        danger: "#f87171",
        dangerFill: "#dc2626",
        ok: "#4ade80",
        warn: "#fbbf24",
        flag: "#fbbf24",
        info: "#60a5fa",
        online: "#22c55e",
        rejected: "#bcaaa4",
        dangerSubtle: "rgba(239,68,68,0.18)",
        okSubtle: "rgba(34,197,94,0.18)",
        warnSubtle: "rgba(245,158,11,0.18)",
        infoSubtle: "rgba(59,130,246,0.18)",
        rejectedSubtle: "rgba(141,110,99,0.24)",
    },
};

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

/**
 * PLACEHOLDER for Android, which is not designed yet: the system's own colors. Every name must be
 * here, because there is no way to fall back to our dark values.
 */
const android = (): Record<ColorName, ColorValue> => {
    const c = Color.android.dynamic;
    return {
        background: c.surface,
        grouped: c.surface,
        surface: c.surfaceContainer,
        raised: c.surfaceContainerHigh,
        fill: c.surfaceContainerHigh,
        fill2: c.surfaceContainerHighest,
        fieldFill: c.surfaceContainerHigh,
        sheetFill: c.surfaceContainerHighest,
        segment: c.surface,
        onGlass: c.surfaceContainerHigh,
        scrim: "rgba(0,0,0,0.34)",
        text: c.onSurface,
        textSecondary: c.onSurfaceVariant,
        textTertiary: c.onSurfaceVariant,
        separator: c.outlineVariant,
        fieldLine: c.outlineVariant,
        accent: c.primary,
        onAccent: c.onPrimary,
        accentText: c.primary,
        pick: c.primary,
        disabledTitle: c.onSurfaceVariant,
        selectedTab: c.primary,
        accentSubtle: c.primaryContainer,
        danger: c.error,
        dangerFill: c.error,
        ok: c.tertiary,
        warn: c.tertiary,
        flag: c.tertiary,
        info: c.primary,
        online: c.tertiary,
        rejected: c.onSurfaceVariant,
        dangerSubtle: c.errorContainer,
        okSubtle: c.surfaceContainerHigh,
        warnSubtle: c.surfaceContainerHigh,
        infoSubtle: c.surfaceContainerHigh,
        rejectedSubtle: c.surfaceContainerHigh,
    };
};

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

/** Follow light and dark by themselves. */
export const colors: Record<ColorName, ColorValue> =
    Platform.OS === "android"
        ? android()
        : (Object.fromEntries(
              names.map((name) => [name, Platform.OS === "ios" ? ios(name) : light[name]])
          ) as Record<ColorName, ColorValue>);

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
