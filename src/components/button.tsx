import { Pressable, type StyleProp, type ViewStyle } from "react-native";

import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

export function Button({
    title,
    onPress,
    disabled,
    style,
}: {
    title: string;
    onPress: () => void;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !!disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => [
                {
                    minHeight: MIN_TOUCH,
                    justifyContent: "center",
                    alignItems: "center",
                    paddingHorizontal: spacing.lg,
                    paddingVertical: spacing.sm,
                    borderRadius: radius.full,
                    borderCurve: "continuous",
                    backgroundColor: colors.fill,
                    opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
                },
                style,
            ]}
        >
            <ThemedText
                variant="headline"
                style={{ color: colors.accentText, textAlign: "center" }}
            >
                {title}
            </ThemedText>
        </Pressable>
    );
}
