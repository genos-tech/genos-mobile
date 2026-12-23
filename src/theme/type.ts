/**
 * PLACEHOLDER text styles. Sizes are Apple's defaults, and `dynamicTypeRamp` makes each one grow
 * the way the system's own style does when the person asks for larger text.
 */
import type { TextProps, TextStyle } from "react-native";

import { colors } from "./colors";

type Variant = { style: TextStyle; ramp: NonNullable<TextProps["dynamicTypeRamp"]> };

export const type = {
    title: { ramp: "title2", style: { fontSize: 22, fontWeight: "700", color: colors.text } },
    headline: { ramp: "headline", style: { fontSize: 17, fontWeight: "600", color: colors.text } },
    body: { ramp: "body", style: { fontSize: 17, color: colors.text } },
    secondary: { ramp: "subheadline", style: { fontSize: 15, color: colors.textSecondary } },
} satisfies Record<string, Variant>;

export type TypeVariant = keyof typeof type;
