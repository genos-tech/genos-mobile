import type { SymbolViewProps } from "expo-symbols";
import type { ColorValue, ViewStyle } from "react-native";
import { Pressable } from "react-native";

import { ChangingSymbol } from "@/components/moves";
import { colors, icons } from "@/theme";

/** The circle of a to-do. `style` gives it the room around it that a thumb needs. */
export function Check({
    done,
    size,
    label,
    style,
    onPress,
    symbol,
}: {
    /** Drawn in place of the circle, for a task that is finished and not done. */
    symbol?: { name: SymbolViewProps["name"]; color: ColorValue };
    done: boolean;
    size: number;
    label: string;
    style: ViewStyle;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={label}
            accessibilityState={{ checked: done }}
            onPress={onPress}
            style={({ pressed }) => [style, { opacity: pressed ? 0.5 : 1 }]}
        >
            <ChangingSymbol
                name={symbol?.name ?? (done ? icons.doneFilled : "circle")}
                tintColor={symbol?.color ?? (done ? colors.ok : colors.textTertiary)}
                size={size}
            />
        </Pressable>
    );
}
