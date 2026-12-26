import { Text, type TextProps } from "react-native";

import { type, type TypeVariant } from "@/theme";

/**
 * `standard` is what the system's own labels do. Without it a Japanese sentence breaks after any
 * character, and its last line is often one character alone.
 */
export function ThemedText({
    variant = "body",
    style,
    ...props
}: TextProps & { variant?: TypeVariant }) {
    const { ramp, style: base } = type[variant];
    return (
        <Text
            dynamicTypeRamp={ramp}
            lineBreakStrategyIOS="standard"
            style={[base, style]}
            {...props}
        />
    );
}
