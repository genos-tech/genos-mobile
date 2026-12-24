import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Pressable, View } from "react-native";

import { colors, MIN_TOUCH } from "@/theme";

import { ThemedText } from "./themed-text";

const HEIGHT = 36;

/** One of a few, all in view, as the system's own segmented control, with room for a symbol. */
export function Segments<T extends string>({
    options,
    value,
    onChange,
    grouped,
}: {
    options: { value: T; label: string; icon?: SymbolViewProps["name"] }[];
    value: T;
    onChange: (value: T) => void;
    /** On the darker ground of a screen with cards. */
    grouped?: boolean;
}) {
    return (
        <View style={{ flex: 1, minHeight: MIN_TOUCH, justifyContent: "center" }}>
            <View
                style={{
                    position: "absolute",
                    start: 0,
                    end: 0,
                    height: HEIGHT,
                    borderRadius: HEIGHT / 2,
                    backgroundColor: grouped ? colors.fill2 : colors.sheetFill,
                }}
            />
            <View style={{ flexDirection: "row", paddingHorizontal: 2 }}>
                {options.map((option) => {
                    const selected = option.value === value;
                    return (
                        <Pressable
                            key={option.value}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => {
                                if (!selected) onChange(option.value);
                            }}
                            // Lower than a comfortable target; what is tapped is not.
                            style={{ flex: 1, minHeight: MIN_TOUCH, justifyContent: "center" }}
                        >
                            {({ pressed }) => (
                                <View
                                    style={{
                                        height: HEIGHT - 4,
                                        borderRadius: HEIGHT / 2 - 2,
                                        flexDirection: "row",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        gap: 5,
                                        paddingHorizontal: 4,
                                        opacity: pressed && !selected ? 0.6 : 1,
                                        ...(selected && {
                                            backgroundColor: colors.segment,
                                            boxShadow: "0 1px 4px rgba(32, 28, 38, 0.14)",
                                        }),
                                    }}
                                >
                                    {option.icon ? (
                                        <SymbolView
                                            name={option.icon}
                                            tintColor={colors.text}
                                            size={16}
                                        />
                                    ) : null}
                                    <ThemedText
                                        variant="footnote"
                                        numberOfLines={1}
                                        // Three of them share one line, as in the system's own.
                                        maxFontSizeMultiplier={1.2}
                                        style={{
                                            flexShrink: 1,
                                            color: colors.text,
                                            fontWeight: selected ? "600" : "500",
                                        }}
                                    >
                                        {option.label}
                                    </ThemedText>
                                </View>
                            )}
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}
