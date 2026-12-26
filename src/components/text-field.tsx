import {
    Children,
    type ComponentRef,
    createContext,
    type ReactNode,
    type Ref,
    use,
    useImperativeHandle,
    useRef,
    useState,
} from "react";
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { colors, radius, spacing, type } from "@/theme";

import { ThemedText } from "./themed-text";

export type TextFieldRef = ComponentRef<typeof TextInput>;

const InFields = createContext(false);

/** Fields that belong together, as the rows of one card. */
export function FieldCard({ children }: { children: ReactNode }) {
    return (
        <InFields value={true}>
            <View
                style={{
                    borderRadius: radius.rows,
                    borderCurve: "continuous",
                    borderWidth: 1,
                    borderColor: colors.fieldLine,
                    overflow: "hidden",
                    backgroundColor: colors.sheetFill,
                }}
            >
                {Children.toArray(children).map((field, index) => (
                    <View key={index}>
                        {index ? (
                            <View
                                style={{
                                    height: StyleSheet.hairlineWidth,
                                    marginStart: spacing.md,
                                    backgroundColor: colors.separator,
                                }}
                            />
                        ) : null}
                        {field}
                    </View>
                ))}
            </View>
        </InFields>
    );
}

/**
 * One line of input under its label, on a card of its own or as a row of `FieldCard`. `children` is
 * a control inside the field, at its end.
 */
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
    const input = useRef<TextFieldRef>(null);
    useImperativeHandle(ref, () => input.current!, []);
    const row = (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
            {/* The whole row takes the tap, not only the line that is written on. */}
            <Pressable
                accessible={false}
                onPress={() => input.current?.focus()}
                style={{
                    flex: 1,
                    gap: 2,
                    paddingHorizontal: spacing.md,
                    paddingVertical: 10,
                }}
            >
                {/* VoiceOver reads it as the field's name. */}
                <ThemedText
                    variant="footnote"
                    accessible={false}
                    style={focused && { color: colors.accentText }}
                >
                    {label}
                </ThemedText>
                <TextInput
                    ref={input}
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
                    style={[type.body.style, { minHeight: 24, paddingVertical: 0 }, style]}
                    {...props}
                />
            </Pressable>
            {children}
        </View>
    );
    return use(InFields) ? row : <FieldCard>{row}</FieldCard>;
}
