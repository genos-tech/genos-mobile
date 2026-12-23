import { Pressable } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { colors, MIN_TOUCH } from "@/theme";

export function UndoButton({ title, onPress }: { title: string; onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            onPress={onPress}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                justifyContent: "center",
                paddingHorizontal: 12,
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <ThemedText
                variant="callout"
                maxFontSizeMultiplier={1.3}
                style={{ fontWeight: "600", color: colors.accentText }}
            >
                {title}
            </ThemedText>
        </Pressable>
    );
}
