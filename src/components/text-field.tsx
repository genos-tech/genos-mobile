import { type ComponentRef, type ReactNode, type Ref, useState } from "react";
import { TextInput, type TextInputProps, View } from "react-native";

import { colors, MIN_TOUCH, radius, spacing, type } from "@/theme";

import { ThemedText } from "./themed-text";

export type TextFieldRef = ComponentRef<typeof TextInput>;

/** One line of input under its label. `children` is a control inside the field, at its end. */
export function TextField({
    label,
    children,
    ref,
    onFocus,
    onBlur,
    style,
    ...props
}: Omit<TextInputProps, "accessibilityLabel" | "placeholder"> & {
    label: string;
    children?: ReactNode;
    ref?: Ref<TextFieldRef>;
}) {
    const [focused, setFocused] = useState(false);
    return (
        <View style={{ gap: spacing.xs }}>
            {/* VoiceOver reads it as the field's name. */}
            <ThemedText variant="secondary" accessible={false}>
                {label}
            </ThemedText>
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    borderRadius: radius.card,
                    borderCurve: "continuous",
                    borderWidth: 1,
                    borderColor: focused ? colors.accentText : colors.textTertiary,
                    backgroundColor: colors.surface,
                }}
            >
                <TextInput
                    ref={ref}
                    accessibilityLabel={label}
                    selectionColor={colors.accent}
                    onFocus={(event) => {
                        setFocused(true);
                        onFocus?.(event);
                    }}
                    onBlur={(event) => {
                        setFocused(false);
                        onBlur?.(event);
                    }}
                    style={[
                        type.body.style,
                        {
                            flex: 1,
                            minHeight: MIN_TOUCH,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.sm,
                        },
                        style,
                    ]}
                    {...props}
                />
                {children}
            </View>
        </View>
    );
}
