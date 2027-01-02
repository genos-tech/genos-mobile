import { colors } from "@/theme";

/**
 * The one main button of a screen's bar, such as "Save". While it cannot be used it has no colour
 * of its own: the system's grey ground under white words could hardly be read.
 */
export const confirmButton = (disabled = false) =>
    disabled
        ? { variant: "plain" as const, disabled, style: { color: colors.disabledTitle } }
        : { variant: "done" as const, tintColor: colors.accent, disabled };
