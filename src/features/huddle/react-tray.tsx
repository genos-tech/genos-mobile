/**
 * What one can say without a word: an emoji that stands on one's picture for a moment, and a hand
 * that stays up. The button shows what was said, where it was tapped.
 */
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, motion, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { CALL_REACTIONS } from "@shared/huddle-signals";

import { openCall } from "./huddle";
import { Emoji } from "./signal-marks";

const COMES = FadeInDown.duration(motion.change).reduceMotion(ReduceMotion.System);

/** `bottom`: over the buttons of the call. A tap anywhere else puts it away. */
export function ReactTray({
    bottom,
    handUp,
    onClose,
}: {
    bottom: number;
    handUp: boolean;
    onClose: () => void;
}) {
    const { signals } = useMessages().huddle;
    const say = (what: () => void) => () => {
        haptics.selection();
        what();
        onClose();
    };
    return (
        <>
            <Pressable
                testID="tray-outside"
                // A screen reader stays in the tray, and closes it with its own gesture.
                accessible={false}
                onPress={onClose}
                style={[StyleSheet.absoluteFill, { bottom }]}
            />
            <Animated.View
                entering={COMES}
                accessibilityViewIsModal
                onAccessibilityEscape={onClose}
                style={{
                    position: "absolute",
                    bottom,
                    start: spacing.md,
                    end: spacing.md,
                    padding: spacing.sm,
                    gap: spacing.xs,
                    borderRadius: radius.group,
                    borderCurve: "continuous",
                    backgroundColor: colors.raised,
                    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.28)",
                }}
            >
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    {CALL_REACTIONS.map((emoji) => (
                        <Press
                            key={emoji}
                            accessibilityRole="button"
                            accessibilityLabel={format(signals.reactWith, { emoji })}
                            onPress={say(() => openCall()?.react(emoji))}
                            style={{
                                flex: 1,
                                minHeight: 48,
                                alignItems: "center",
                                justifyContent: "center",
                            }}
                        >
                            <Emoji value={emoji} size={30} />
                        </Press>
                    ))}
                </View>
                <Press
                    accessibilityRole="button"
                    accessibilityLabel={handUp ? signals.lowerHand : signals.raiseHand}
                    onPress={say(() => openCall()?.raiseHand(!handUp))}
                    style={{
                        minHeight: MIN_TOUCH,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: spacing.sm,
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm,
                        borderRadius: radius.full,
                        backgroundColor: handUp ? colors.accentSubtle : colors.sheetFill,
                    }}
                >
                    <SymbolView
                        name={handUp ? "hand.raised.slash.fill" : "hand.raised.fill"}
                        tintColor={handUp ? colors.accentText : colors.text}
                        size={20}
                    />
                    <ThemedText
                        variant="callout"
                        maxFontSizeMultiplier={2}
                        style={{
                            flexShrink: 1,
                            fontWeight: "600",
                            color: handUp ? colors.accentText : colors.text,
                        }}
                    >
                        {handUp ? signals.lowerHand : signals.raiseHand}
                    </ThemedText>
                </Press>
            </Animated.View>
        </>
    );
}
