import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";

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
    busy,
    selected,
    on,
    expanded,
    held,
    onSheet,
    onPress,
    onLongPress,
    style,
    around,
    spoken,
    apart,
    children,
}: Place & {
    /** The line starts below the text, after a symbol of this width. */
    indent?: number;
    /** What a screen reader says for the whole row. */
    label?: string;
    busy?: boolean;
    /** Only for a row that is one of a choice. */
    selected?: boolean;
    /** Only for a row that is switched on and off: the whole row is the switch. */
    on?: boolean;
    /** Only for a row that opens and closes more rows. */
    expanded?: boolean;
    /** Marked as held down from outside, such as while its menu is open. */
    held?: boolean;
    /** A sheet stands out from the screen under it, so its cards need another ground. */
    onSheet?: boolean;
    onPress?: () => void;
    /** What else can be done with it. Say it to a screen reader too (`spoken`). */
    onLongPress?: () => void;
    style?: ViewStyle;
    /** What moves the row inside its card, such as a swipe. */
    around?: (row: ReactNode) => ReactNode;
    /** What a screen reader can do with it besides opening it. */
    spoken?: Pick<ViewProps, "accessibilityActions" | "onAccessibilityAction">;
    /** For a text with links: a screen reader stops at each part of it, not at the row. */
    apart?: boolean;
    children: ReactNode;
}) {
    const [touched, setPressed] = useState(false);
    const pressed = touched || held;
    const top = first ? radius.rows : 0;
    const bottom = last ? radius.rows : 0;
    const ground = onSheet
        ? pressed
            ? colors.fill2
            : colors.sheetFill
        : pressed
          ? colors.fill
          : colors.surface;
    const row = (
        <View style={{ backgroundColor: ground }}>
            <Pressable
                accessible={!apart}
                accessibilityRole={on !== undefined ? "switch" : onPress ? "button" : undefined}
                accessibilityLabel={label}
                accessibilityState={{ busy, selected, checked: on, expanded }}
                {...spoken}
                disabled={!onPress || busy}
                onPressIn={() => setPressed(true)}
                onPressOut={() => setPressed(false)}
                onPress={onPress}
                onLongPress={onLongPress}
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
    return (
        <View
            style={{
                marginHorizontal: spacing.md,
                borderCurve: "continuous",
                overflow: "hidden",
                borderTopStartRadius: top,
                borderTopEndRadius: top,
                borderBottomStartRadius: bottom,
                borderBottomEndRadius: bottom,
            }}
        >
            {around ? around(row) : row}
        </View>
    );
}
