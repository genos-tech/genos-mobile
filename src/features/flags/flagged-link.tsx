import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { format } from "@shared/format";

import { useFlaggedCount } from "./use-flags";

/** Its sign stands under the pictures of the chats, and its words under their names. */
const PICTURE = 48;
const GAP = 12;

/** The way to the flagged messages, over the chats. Not there while nothing is flagged. */
export function FlaggedLink() {
    const t = useMessages().flagged;
    const router = useRouter();
    const count = useFlaggedCount();
    const scale = Math.max(1, useWindowDimensions().fontScale);
    if (!count) return null;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={format(t.count, { count })}
            onPress={() => router.push("/flagged")}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: MIN_TOUCH,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
                backgroundColor: pressed ? colors.fill : undefined,
            })}
        >
            <View style={{ minWidth: PICTURE, alignItems: "center" }}>
                <SymbolView name="flag.fill" tintColor={colors.warn} size={19 * scale} />
            </View>
            <ThemedText style={{ flex: 1, fontWeight: "500" }}>{t.title}</ThemedText>
            <ThemedText
                variant="secondary"
                style={{ color: colors.textTertiary, fontVariant: ["tabular-nums"] }}
            >
                {count}
            </ThemedText>
            <SymbolView name="chevron.forward" tintColor={colors.textTertiary} size={14 * scale} />
        </Pressable>
    );
}
