import { SymbolView } from "expo-symbols";

import { colors, MIN_TOUCH, radius, spacing, useIconScale } from "@/theme";

import { Press } from "./press";
import { ThemedText } from "./themed-text";

/** One of a few, side by side: the chosen one is tinted and ticked. */
export function ChoiceChip({
    name,
    selected,
    onPress,
}: {
    name: string;
    selected: boolean;
    onPress: () => void;
}) {
    const scale = useIconScale();
    const color = selected ? colors.accentText : colors.text;
    return (
        <Press
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={{
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.md,
                borderRadius: radius.full,
                backgroundColor: selected ? colors.accentSubtle : colors.sheetFill,
            }}
        >
            {selected ? (
                <SymbolView
                    name="checkmark"
                    weight="semibold"
                    tintColor={color}
                    size={14 * scale}
                />
            ) : null}
            <ThemedText variant="secondary" style={{ fontWeight: "500", color, flexShrink: 1 }}>
                {name}
            </ThemedText>
        </Press>
    );
}
