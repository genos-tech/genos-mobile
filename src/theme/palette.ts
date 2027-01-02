/**
 * The light and dark values of the app's colors: the decided design; change them here and nowhere
 * else. Nothing is imported, because the Android project's colors are written from them at build
 * time (`plugins/with-android.js`).
 */
const light = {
    background: "#ffffff",
    grouped: "#f6f4f9",
    surface: "#ffffff",
    raised: "#ffffff",
    fill: "#f0eef4",
    fill2: "#e6e3ec",
    /** A button that is not the main one. In the dark one step above `fill`, which has almost no
     *  edge on a card. */
    buttonFill: "#f0eef4",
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

export const palette: Record<"light" | "dark", Record<ColorName, string>> = {
    light,
    dark: {
        background: "#0d0b11",
        grouped: "#0d0b11",
        surface: "#1b181f",
        raised: "#25222a",
        fill: "#25222a",
        fill2: "#332f39",
        buttonFill: "#37333f",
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
