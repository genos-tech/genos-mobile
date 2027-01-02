/**
 * Where the background of one's camera is chosen: in the settings, and before a huddle. Small
 * pictures in a row, the chosen one ticked.
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Image, ScrollView, View } from "react-native";

import { Press } from "@/components/press";
import { CardRow, type Place, ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, radius, spacing, useIconScale } from "@/theme";
import { type Background, BACKGROUNDS } from "@shared/huddle-prefs";

import { saveHuddlePrefs, useHuddlePrefs } from "./prefs";

/** Small copies of the pictures the camera puts behind a person (`modules/genos-background`). */
const PICTURES: Partial<Record<Background, number>> = {
    shelves: require("../../../assets/backgrounds/shelves.jpg"),
    window: require("../../../assets/backgrounds/window.jpg"),
    hills: require("../../../assets/backgrounds/hills.jpg"),
    shapes: require("../../../assets/backgrounds/shapes.jpg"),
};
/** The two that are no picture. */
const SYMBOLS: Partial<Record<Background, SymbolViewProps["name"]>> = {
    none: "nosign",
    blur: "drop.halffull",
};
const WIDTH = 88;

export function BackgroundRow({ place }: { place: Place }) {
    const t = useMessages().huddle.settings;
    const { background } = useHuddlePrefs();
    const scale = useIconScale();
    const width = Math.round(WIDTH * scale);
    // The chosen one is in sight when the row comes up.
    const start = Math.max(0, BACKGROUNDS.indexOf(background) - 2) * (width + spacing.sm);
    return (
        <CardRow {...place} onSheet apart style={{ paddingHorizontal: 0 }}>
            <View style={{ gap: spacing.sm, paddingVertical: spacing.sm + 3 }}>
                <ThemedText style={{ paddingHorizontal: ROW_START }}>{t.background}</ThemedText>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentOffset={{ x: start, y: 0 }}
                    contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: ROW_START }}
                >
                    {BACKGROUNDS.map((kind) => {
                        const chosen = kind === background;
                        const picture = PICTURES[kind];
                        return (
                            <Press
                                key={kind}
                                accessibilityRole="button"
                                accessibilityLabel={t.backgrounds[kind]}
                                accessibilityState={{ selected: chosen }}
                                onPress={() => saveHuddlePrefs({ background: kind })}
                                style={{ width, gap: spacing.xs }}
                            >
                                <View
                                    style={{
                                        aspectRatio: 16 / 10,
                                        overflow: "hidden",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        borderRadius: radius.card,
                                        borderCurve: "continuous",
                                        borderWidth: 3,
                                        borderColor: chosen ? colors.accent : "transparent",
                                        backgroundColor: colors.fill2,
                                    }}
                                >
                                    {picture ? (
                                        <Image
                                            source={picture}
                                            resizeMode="cover"
                                            style={{ width: "100%", height: "100%" }}
                                        />
                                    ) : (
                                        <SymbolView
                                            name={SYMBOLS[kind]!}
                                            tintColor={colors.textSecondary}
                                            size={22 * scale}
                                        />
                                    )}
                                    {chosen ? (
                                        <View style={{ position: "absolute", end: 2, bottom: 2 }}>
                                            <SymbolView
                                                name="checkmark.circle.fill"
                                                tintColor={colors.accent}
                                                size={18 * scale}
                                            />
                                        </View>
                                    ) : null}
                                </View>
                                <ThemedText
                                    variant="caption"
                                    numberOfLines={2}
                                    style={{
                                        textAlign: "center",
                                        color: chosen ? colors.text : colors.textSecondary,
                                    }}
                                >
                                    {t.backgrounds[kind]}
                                </ThemedText>
                            </Press>
                        );
                    })}
                </ScrollView>
            </View>
        </CardRow>
    );
}
