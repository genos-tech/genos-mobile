/**
 * A round button of a call, with a small word under it. The word names the thing and stays; the
 * shape of the button says how it stands.
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { ActivityIndicator, View } from "react-native";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { colors, radius, spacing } from "@/theme";

import { Emoji } from "./signal-marks";

export const ROUND = 56;
/** The room of the word under a button, at the largest it grows to. */
export const WORD_ROOM = 22;

export function RoundButton({
    icon,
    emoji,
    size = ROUND,
    label,
    word,
    width,
    open,
    on,
    danger,
    busy,
    disabled,
    onPress,
}: {
    icon: SymbolViewProps["name"];
    /** In the symbol's place for a moment: what was just sent with it. */
    emoji?: string | null;
    size?: number;
    /** What a press does. */
    label: string;
    /** What stands under it. */
    word: string;
    /** The room for the button and its word, where they stand close together. */
    width?: number;
    /** Of a button that opens something over itself: whether that is there. */
    open?: boolean;
    /** Of a switch: what it switches is in use. */
    on?: boolean;
    danger?: boolean;
    busy?: boolean;
    disabled?: boolean;
    onPress: () => void;
}) {
    const tint = danger || on ? colors.onAccent : colors.text;
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy, expanded: open }}
            disabled={disabled || busy}
            onPress={onPress}
            style={{
                width: width ?? size,
                minWidth: size,
                alignItems: "center",
                gap: spacing.xs,
                opacity: disabled ? 0.4 : 1,
            }}
        >
            <View
                style={{
                    width: size,
                    height: size,
                    borderRadius: radius.full,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: danger
                        ? colors.dangerFill
                        : on
                          ? colors.accent
                          : colors.fill2,
                }}
            >
                {busy ? (
                    <ActivityIndicator color={tint} />
                ) : emoji ? (
                    <Emoji value={emoji} size={26} />
                ) : (
                    <SymbolView name={icon} tintColor={tint} size={24} />
                )}
            </View>
            <ThemedText
                variant="caption"
                numberOfLines={1}
                adjustsFontSizeToFit
                // Seven of them stand in one line: they cannot grow far.
                maxFontSizeMultiplier={1.25}
                style={{ color: colors.textSecondary, textAlign: "center" }}
            >
                {word}
            </ThemedText>
        </Press>
    );
}
