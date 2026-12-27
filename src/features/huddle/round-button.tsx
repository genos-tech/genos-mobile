/** A round button of a call: a symbol only, whose shape says how things stand. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { ActivityIndicator } from "react-native";

import { Press } from "@/components/press";
import { colors, radius } from "@/theme";

import { Emoji } from "./signal-marks";

export const ROUND = 56;

export function RoundButton({
    icon,
    emoji,
    size = ROUND,
    label,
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
                width: size,
                height: size,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: danger ? colors.dangerFill : on ? colors.accent : colors.fill2,
                opacity: disabled ? 0.4 : 1,
            }}
        >
            {busy ? (
                <ActivityIndicator color={tint} />
            ) : emoji ? (
                <Emoji value={emoji} size={26} />
            ) : (
                <SymbolView name={icon} tintColor={tint} size={24} />
            )}
        </Press>
    );
}
