import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";

/** Stands for rows that are left out: how many they are, and a tap shows or hides them. */
export function FoldRow({
    text,
    open,
    onToggle,
}: {
    text: string;
    open: boolean;
    onToggle: () => void;
}) {
    const t = useMessages().tasks.fold;
    const scale = useIconScale();
    const large = useLargeText();
    const action = open ? t.hide : t.show;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${text}. ${action}`}
            accessibilityState={{ expanded: open }}
            onPress={onToggle}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                flexDirection: large ? "column" : "row",
                alignItems: large ? "flex-start" : "center",
                gap: large ? spacing.xs : spacing.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <SymbolView
                name={open ? "chevron.up" : "chevron.down"}
                tintColor={colors.textTertiary}
                size={15 * scale}
            />
            <ThemedText variant="secondary" style={large ? undefined : { flex: 1 }}>
                {text}
            </ThemedText>
            <ThemedText
                variant="secondary"
                style={{ color: colors.accentText, fontWeight: "600" }}
            >
                {action}
            </ThemedText>
        </Pressable>
    );
}
