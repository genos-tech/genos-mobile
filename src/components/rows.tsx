import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";

import { colors, radius, spacing } from "@/theme";

/** Where a row stands in its card. Every row draws its own part of the card, so a list can be long. */
export interface Place {
    first: boolean;
    last: boolean;
}

export const placeOf = (index: number, count: number): Place => ({
    first: index === 0,
    last: index === count - 1,
});

/** The space before the text of a row. */
export const ROW_START = 14;

/** One row of a card, with a fine line to the next. A button when it opens something. */
export function CardRow({
    first,
    last,
    indent = 0,
    label,
    expanded,
    busy,
    selected,
    held,
    onSheet,
    onPress,
    style,
    children,
}: Place & {
    /** The line starts below the text, after a symbol of this width. */
    indent?: number;
    /** What a screen reader says for the whole row. */
    label?: string;
    /** Only for a row that opens something below itself. */
    expanded?: boolean;
    busy?: boolean;
    /** Only for a row that is one of a choice. */
    selected?: boolean;
    /** Marked as held down from outside, such as while its menu is open. */
    held?: boolean;
    /** A sheet stands out from the screen under it, so its cards need another ground. */
    onSheet?: boolean;
    onPress?: () => void;
    style?: ViewStyle;
    children: ReactNode;
}) {
    const [touched, setPressed] = useState(false);
    const pressed = touched || held;
    const top = first ? radius.rows : 0;
    const bottom = last ? radius.rows : 0;
    return (
        <View
            style={{
                marginHorizontal: spacing.md,
                backgroundColor: onSheet
                    ? pressed
                        ? colors.fill2
                        : colors.sheetFill
                    : pressed
                      ? colors.fill
                      : colors.surface,
                borderCurve: "continuous",
                borderTopStartRadius: top,
                borderTopEndRadius: top,
                borderBottomStartRadius: bottom,
                borderBottomEndRadius: bottom,
            }}
        >
            <Pressable
                accessible
                accessibilityRole={onPress ? "button" : undefined}
                accessibilityLabel={label}
                accessibilityState={{ expanded, busy, selected }}
                disabled={!onPress || busy}
                onPressIn={() => setPressed(true)}
                onPressOut={() => setPressed(false)}
                onPress={onPress}
                style={[{ paddingHorizontal: ROW_START }, style]}
            >
                {children}
            </Pressable>
            {last ? null : (
                <View
                    style={{
                        position: "absolute",
                        bottom: 0,
                        end: 0,
                        start: ROW_START + indent,
                        height: StyleSheet.hairlineWidth,
                        backgroundColor: colors.separator,
                    }}
                />
            )}
        </View>
    );
}
