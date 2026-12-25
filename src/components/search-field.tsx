import { SymbolView } from "expo-symbols";
import { Pressable, TextInput, View } from "react-native";

import { colors, MIN_TOUCH, radius, spacing, type } from "@/theme";

/** A field to search with, for a sheet: a screen with a navigation bar uses the system's. */
export function SearchField({
    value,
    onChange,
    placeholder,
    clear,
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    /** What the button that empties it is called. */
    clear: string;
}) {
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                paddingStart: 12,
                borderRadius: radius.card,
                borderCurve: "continuous",
                backgroundColor: colors.sheetFill,
            }}
        >
            <SymbolView name="magnifyingglass" tintColor={colors.textSecondary} size={17} />
            <TextInput
                value={value}
                onChangeText={onChange}
                placeholder={placeholder}
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel={placeholder}
                selectionColor={colors.accent}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                // Larger, and the words fill the field to its edge.
                maxFontSizeMultiplier={1.4}
                style={[type.body.style, { flex: 1, minHeight: MIN_TOUCH }]}
            />
            {value ? (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={clear}
                    onPress={() => onChange("")}
                    style={{
                        width: MIN_TOUCH,
                        height: MIN_TOUCH,
                        alignItems: "center",
                        justifyContent: "center",
                    }}
                >
                    <SymbolView
                        name="xmark.circle.fill"
                        tintColor={colors.textTertiary}
                        size={18}
                    />
                </Pressable>
            ) : null}
        </View>
    );
}
