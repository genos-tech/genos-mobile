import { Text, type TextProps } from "react-native";

import { type, type TypeVariant } from "@/theme";

export function ThemedText({
    variant = "body",
    style,
    ...props
}: TextProps & { variant?: TypeVariant }) {
    const { ramp, style: base } = type[variant];
    return <Text dynamicTypeRamp={ramp} style={[base, style]} {...props} />;
}
