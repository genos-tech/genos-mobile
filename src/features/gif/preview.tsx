import { Image, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useFile } from "@/features/files/use-files";
import { useReducedMotion } from "@/platform/reduced-motion";
import { colors } from "@/theme";
import { stillOf } from "@shared/gif";

/** A small GIF that fills its frame. It stands still when the person asked for less movement. */
export function GifPreview({ url, title }: { url: string; title: string }) {
    const still = useReducedMotion();
    const state = useFile(still ? stillOf(url) : url, "gif.gif", true);
    if (state.status === "ready" && state.file.picture) {
        return (
            <Image
                source={{ uri: state.file.uri }}
                // The whole of it: many have words at their edges.
                resizeMode="contain"
                accessibilityIgnoresInvertColors
                style={{ width: "100%", height: "100%" }}
            />
        );
    }
    if (state.status === "loading" || state.status === "none") return null;
    return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 4 }}>
            <ThemedText
                variant="footnote"
                numberOfLines={3}
                maxFontSizeMultiplier={1.4}
                style={{ textAlign: "center", color: colors.textSecondary }}
            >
                {title || "GIF"}
            </ThemedText>
        </View>
    );
}
