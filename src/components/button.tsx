import type { ReactNode } from "react";
import {
    ActivityIndicator,
    Pressable,
    type PressableProps,
    type StyleProp,
    View,
    type ViewStyle,
} from "react-native";

import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

const VARIANTS = {
    /** The one main action of a screen. */
    primary: { background: colors.accent, text: colors.onAccent },
    secondary: { background: colors.fill, text: colors.accentText },
    /** Next to other companies' names, which are not in our color. */
    neutral: { background: colors.fill, text: colors.text },
    link: { background: undefined, text: colors.accentText },
    /** Takes something away. */
    danger: { background: colors.fill, text: colors.danger },
} as const;

export function Button({
    title,
    onPress,
    variant = "secondary",
    small,
    icon,
    busy,
    disabled,
    style,
    ...accessibility
}: {
    title: string;
    onPress: () => void;
    variant?: keyof typeof VARIANTS;
    /** Smaller words, one of several next to each other. As high as any other. */
    small?: boolean;
    icon?: ReactNode;
    /** The action runs: the button shows it and takes no second press. */
    busy?: boolean;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
} & Pick<PressableProps, "accessibilityRole" | "accessibilityHint">) {
    const { background, text } = VARIANTS[variant];
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
            disabled={disabled || busy}
            onPress={onPress}
            style={({ pressed }) => [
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
                    backgroundColor: background,
                    opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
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
        </Pressable>
    );
}
