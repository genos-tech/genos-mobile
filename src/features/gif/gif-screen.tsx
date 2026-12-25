import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SearchField } from "@/components/search-field";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { markScreenOpened, testQuery } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import type { Gif } from "@shared/gif";

import { answerGif } from "./pick";
import { GifPreview } from "./preview";
import { useGifSearch } from "./use-gif-search";

const GAP = spacing.sm;

/** GIFs to put into a message: what is popular, and a search. */
export function GifScreen() {
    const t = useMessages();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const [query, setQuery] = useState(testQuery);
    const { gifs, loading, problem, more, retry } = useGifSearch(query);
    const cell = Math.floor((width - 2 * spacing.md - GAP) / 2);

    useEffect(() => {
        markScreenOpened("gif");
        // Also when it is swiped away.
        return () => answerGif(null);
    }, []);

    const pick = (gif: Gif) => {
        haptics.selection();
        answerGif(gif);
        router.back();
    };

    // As in the emoji sheet: one header, then the list, so that the native sheet lays them out.
    return (
        <>
            <View collapsable={false} style={{ paddingTop: spacing.lg }}>
                <View style={{ paddingHorizontal: spacing.md }}>
                    <SearchField
                        value={query}
                        onChange={setQuery}
                        placeholder={t.gif.search}
                        clear={t.gif.clear}
                    />
                </View>
                {/* The service asks for its name to be shown. */}
                <ThemedText
                    variant="footnote"
                    maxFontSizeMultiplier={1.4}
                    style={{
                        alignSelf: "flex-end",
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.xs,
                    }}
                >
                    {t.gif.attribution}
                </ThemedText>
            </View>
            <FlatList
                testID="gifs"
                data={problem ? [] : gifs}
                keyExtractor={(gif) => gif.id}
                numColumns={2}
                columnWrapperStyle={{ gap: GAP }}
                contentContainerStyle={{
                    gap: GAP,
                    paddingHorizontal: spacing.md,
                    paddingBottom: insets.bottom + spacing.md,
                }}
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="on-drag"
                onEndReached={more}
                onEndReachedThreshold={0.6}
                renderItem={({ item }) => (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={item.title || "GIF"}
                        onPress={() => pick(item)}
                        style={({ pressed }) => ({
                            width: cell,
                            height: Math.round(cell * 0.75),
                            overflow: "hidden",
                            borderRadius: radius.card,
                            borderCurve: "continuous",
                            backgroundColor: colors.sheetFill,
                            opacity: pressed ? 0.6 : 1,
                        })}
                    >
                        <GifPreview url={item.preview} title={item.title} />
                    </Pressable>
                )}
                ListEmptyComponent={
                    <View style={{ alignItems: "center", gap: spacing.sm, padding: spacing.lg }}>
                        {loading ? (
                            <ActivityIndicator
                                accessibilityLabel={t.loading}
                                color={colors.textSecondary}
                            />
                        ) : (
                            <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                                {problem === "not-set-up"
                                    ? t.gif.notSetUp
                                    : problem === "offline"
                                      ? t.gif.offline
                                      : problem
                                        ? t.gif.failed
                                        : t.gif.none}
                            </ThemedText>
                        )}
                        {problem && problem !== "not-set-up" ? (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t.error.retry}
                                onPress={retry}
                                style={({ pressed }) => ({
                                    minHeight: MIN_TOUCH,
                                    justifyContent: "center",
                                    paddingHorizontal: spacing.md,
                                    opacity: pressed ? 0.5 : 1,
                                })}
                            >
                                <ThemedText style={{ color: colors.accentText }}>
                                    {t.error.retry}
                                </ThemedText>
                            </Pressable>
                        ) : null}
                    </View>
                }
            />
        </>
    );
}
