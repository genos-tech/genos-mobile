/**
 * The system's text styles (San Francisco). Sizes are Apple's defaults, and `dynamicTypeRamp`
 * makes each one grow the way the system's own style does when the person asks for larger text.
 */
import type { TextProps, TextStyle } from "react-native";

import { colors } from "./colors";

type Variant = { style: TextStyle; ramp: NonNullable<TextProps["dynamicTypeRamp"]> };

export const type = {
    largeTitle: { ramp: "largeTitle", style: { fontSize: 34, color: colors.text } },
    title: { ramp: "title2", style: { fontSize: 22, fontWeight: "700", color: colors.text } },
    title3: { ramp: "title3", style: { fontSize: 20, fontWeight: "600", color: colors.text } },
    headline: { ramp: "headline", style: { fontSize: 17, fontWeight: "600", color: colors.text } },
    body: { ramp: "body", style: { fontSize: 17, color: colors.text } },
    callout: { ramp: "callout", style: { fontSize: 16, color: colors.text } },
    secondary: { ramp: "subheadline", style: { fontSize: 15, color: colors.textSecondary } },
    footnote: { ramp: "footnote", style: { fontSize: 13, color: colors.textSecondary } },
    caption: { ramp: "caption1", style: { fontSize: 12, color: colors.textTertiary } },
} satisfies Record<string, Variant>;

export type TypeVariant = keyof typeof type;
