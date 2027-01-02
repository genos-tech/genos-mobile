/** The parts of the sheets of report and block, which stand on a raised ground. */
import { type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

export function Card({ children }: { children: ReactNode }) {
    return (
        <View
            style={{
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.sheetFill,
                overflow: "hidden",
            }}
        >
            {children}
        </View>
    );
}

const line = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
} as const;

/** One of several: the chosen one has the tick. `ring`: each one shows that it can be chosen. */
export function ChoiceRow({
    title,
    hint,
    chosen,
    disabled,
    first,
    ring,
    onPress,
}: {
    title: string;
    hint?: string;
    chosen: boolean;
    ring?: boolean;
    disabled?: boolean;
    first?: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={title}
            accessibilityHint={hint}
            accessibilityState={{ selected: chosen, checked: chosen, disabled: !!disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH + spacing.xs,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                marginStart: ROW_START,
                paddingEnd: ROW_START,
                paddingVertical: spacing.sm,
                opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
                ...(first ? {} : line),
            })}
        >
            <View style={{ flex: 1 }}>
                <ThemedText>{title}</ThemedText>
                {hint ? <ThemedText variant="footnote">{hint}</ThemedText> : null}
            </View>
            {ring ? (
                <LineSymbol
                    name={chosen ? "checkmark.circle.fill" : "circle"}
                    tintColor={chosen ? colors.accentText : colors.textTertiary}
                    size={22}
                />
            ) : chosen ? (
                <LineSymbol name="checkmark" tintColor={colors.accentText} size={18} />
            ) : null}
        </Pressable>
    );
}

export function SwitchRow({
    title,
    hint,
    value,
    disabled,
    first,
    onChange,
}: {
    title: string;
    hint?: string;
    value: boolean;
    disabled?: boolean;
    first?: boolean;
    onChange: (value: boolean) => void;
}) {
    return (
        <View
            style={{
                minHeight: MIN_TOUCH + spacing.xs,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                marginStart: ROW_START,
                paddingEnd: ROW_START,
                paddingVertical: spacing.sm,
                ...(first ? {} : line),
            }}
        >
            <View style={{ flex: 1 }}>
                <ThemedText accessible={false}>{title}</ThemedText>
                {hint ? (
                    <ThemedText variant="footnote" accessible={false}>
                        {hint}
                    </ThemedText>
                ) : null}
            </View>
            <Switch
                accessibilityLabel={title}
                accessibilityHint={hint}
                value={value}
                disabled={disabled}
                onValueChange={onChange}
                trackColor={{ true: colors.accent }}
                // By itself it is at the top of its row.
                style={{ alignSelf: "center" }}
            />
        </View>
    );
}
