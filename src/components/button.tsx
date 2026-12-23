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
} as const;

export function Button({
    title,
    onPress,
    variant = "secondary",
    icon,
    busy,
    disabled,
    style,
    ...accessibility
}: {
    title: string;
    onPress: () => void;
    variant?: keyof typeof VARIANTS;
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
                    flexDirection: "row",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal: variant === "link" ? spacing.sm : spacing.lg,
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
                variant={variant === "link" ? "body" : "headline"}
                style={{ color: text, textAlign: "center", flexShrink: 1 }}
            >
                {title}
            </ThemedText>
        </Pressable>
    );
}
