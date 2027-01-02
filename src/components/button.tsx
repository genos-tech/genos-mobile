import type { ReactNode } from "react";
import {
    ActivityIndicator,
    type PressableProps,
    type StyleProp,
    View,
    type ViewStyle,
} from "react-native";

import { Press } from "./press";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

/** The only five buttons of the app. A place to go to is a row, not a button. */
const VARIANTS = {
    /** The one main action of a screen. */
    primary: { ground: "accent", text: colors.onAccent },
    /** Any other action. */
    neutral: { ground: "buttonFill", text: colors.text },
    /** A small way out, next to one of the others or under a text. */
    link: { ground: null, text: colors.accentText },
    /** Takes something away. */
    danger: { ground: "buttonFill", text: colors.danger },
    /** Takes something away for good: the main action of a sheet that asks before it. */
    destroy: { ground: "dangerFill", text: colors.onAccent },
} as const;

export function Button({
    title,
    spoken = title,
    onPress,
    variant = "neutral",
    small,
    onSheet,
    icon,
    busy,
    disabled,
    style,
    ...accessibility
}: {
    title: string;
    /** What a screen reader says, where the title alone does not tell one row's from another's. */
    spoken?: string;
    onPress: () => void;
    variant?: keyof typeof VARIANTS;
    /** Smaller words, one of several next to each other. As high as any other. */
    small?: boolean;
    /** A sheet stands out from the screen under it, and the usual ground would be lost on it. */
    onSheet?: boolean;
    icon?: ReactNode;
    /** The action runs: the button shows it and takes no second press. */
    busy?: boolean;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
} & Pick<PressableProps, "accessibilityRole" | "accessibilityHint">) {
    const { ground, text } = VARIANTS[variant];
    const background = ground && colors[ground === "buttonFill" && onSheet ? "sheetFill" : ground];
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={spoken}
            accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
            disabled={disabled || busy}
            onPress={onPress}
            style={[
                {
                    minHeight: MIN_TOUCH,
                    // Long titles wrap instead of leaving the row.
                    maxWidth: "100%",
                    flexDirection: "row",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal:
                        variant === "link" ? spacing.sm : small ? spacing.md : spacing.lg,
                    paddingVertical: spacing.sm,
                    borderRadius: radius.full,
                    borderCurve: "continuous",
                    backgroundColor: background ?? undefined,
                    opacity: disabled ? 0.4 : 1,
                },
                style,
            ]}
            {...accessibility}
        >
            {/* In the icon's place, so the title stays where it is read. */}
            {busy ? <ActivityIndicator color={text} /> : icon ? <View>{icon}</View> : null}
            <ThemedText
                variant={variant === "link" ? "body" : small ? "secondary" : "headline"}
                style={[
                    { color: text, textAlign: "center", flexShrink: 1 },
                    small && { fontWeight: "600" },
                ]}
            >
                {title}
            </ThemedText>
        </Press>
    );
}
