/**
 * The line above the tab bar on every tab: write something down on the left, ask Genos on the
 * right. Two buttons, because asking uses AI credits and writing down does not. The system gives
 * it its glass and folds it into the tab bar while scrolling.
 */
import { router } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { SymbolView } from "expo-symbols";
import { Image, Pressable, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { sawLayout } from "@/platform/diagnosis";
import { markCheck } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, spacing } from "@/theme";

import genosMark from "../../../assets/genos-mark.png";

export function GenosLine() {
    const t = useMessages();
    const placement = NativeTabs.BottomAccessory.usePlacement();
    return (
        <View
            onLayout={() => {
                sawLayout("6-line");
                markCheck("genosLine", placement);
            }}
            style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
        >
            <Pressable
                // Named by what it shows, so Voice Control can press it by saying that.
                accessibilityRole="button"
                onPress={() => router.push("/capture")}
                style={({ pressed }) => ({
                    flex: 1,
                    minHeight: MIN_TOUCH,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingStart: spacing.md,
                    opacity: pressed ? 0.6 : 1,
                })}
            >
                <SymbolView name="pencil.line" tintColor={colors.textTertiary} size={18} />
                <ThemedText
                    variant="callout"
                    numberOfLines={1}
                    // The system fixes the line's height, so the text cannot grow without end.
                    maxFontSizeMultiplier={1.3}
                    style={{ flexShrink: 1, color: colors.textTertiary }}
                >
                    {t.capture.line}
                </ThemedText>
            </Pressable>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.ask.open}
                onPress={() => router.push("/ask")}
                style={({ pressed }) => ({
                    width: MIN_TOUCH + spacing.sm,
                    minHeight: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.6 : 1,
                })}
            >
                {/* The mark has its own colors and is never tinted. */}
                <Image source={genosMark} style={{ width: 24, height: 23 }} />
            </Pressable>
        </View>
    );
}
