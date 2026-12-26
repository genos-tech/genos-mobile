import { colors } from "@/theme";

/**
 * The one main button of a screen's bar, such as "Save". The system greys its ground while it
 * cannot be used, but in the dark leaves its words as white as when it can.
 */
export const confirmButton = (disabled = false) => ({
    variant: "done" as const,
    tintColor: colors.accent,
    disabled,
    ...(disabled && { style: { color: colors.disabledTitle } }),
});
