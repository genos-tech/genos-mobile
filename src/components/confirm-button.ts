import { colors } from "@/theme";

/**
 * The one main button of a screen's bar, such as "Save". While it cannot be used it has no colour
 * of its own: the system's grey ground under white words could hardly be read. iOS dims the words
 * of a disabled button itself, so it gets the text colour: a grey of ours would be dimmed twice.
 */
export const confirmButton = (disabled = false) =>
    disabled
        ? { variant: "plain" as const, disabled, style: { color: colors.text } }
        : { variant: "done" as const, tintColor: colors.accent, disabled };
