import { type SymbolViewProps } from "expo-symbols";
import { Image, Pressable, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";

import genosMark from "../../../assets/genos-mark.png";

const IDEAS: { name: "today" | "changed" | "waiting"; icon: SymbolViewProps["name"] }[] = [
    { name: "today", icon: "checkmark.circle" },
    { name: "changed", icon: "clock" },
    { name: "waiting", icon: "person.2" },
];

/** Before the first question: what this is for, and three questions to start from. */
export function FirstQuestion({
    typed,
    onIdea,
}: {
    typed: string;
    onIdea: (question: string) => void;
}) {
    const t = useMessages().ask;
    // A tap replaces what is in the field, so never the person's own words.
    const own = typed.trim() !== "" && !IDEAS.some(({ name }) => t.ideas[name] === typed);
    return (
        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xl, gap: spacing.lg }}>
            <View style={{ alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md }}>
                <Image
                    source={genosMark}
                    accessible={false}
                    style={{ width: 60, height: 57, marginBottom: spacing.sm }}
                />
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    style={{ textAlign: "center" }}
                >
                    {t.title}
                </ThemedText>
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {t.body}
                </ThemedText>
            </View>
            <View style={{ gap: spacing.sm }}>
                {(own ? [] : IDEAS).map(({ name, icon }) => (
                    <Pressable
                        key={name}
                        accessibilityRole="button"
                        accessibilityLabel={t.ideas[name]}
                        onPress={() => onIdea(t.ideas[name])}
                        style={({ pressed }) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                            minHeight: 52,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.sm,
                            borderRadius: radius.rows,
                            borderCurve: "continuous",
                            backgroundColor: pressed ? colors.fill2 : colors.fill,
                        })}
                    >
                        <LineSymbol name={icon} tintColor={colors.accentText} size={22} />
                        <ThemedText style={{ flex: 1 }}>{t.ideas[name]}</ThemedText>
                    </Pressable>
                ))}
            </View>
            <ThemedText
                variant="footnote"
                style={{ textAlign: "center", paddingHorizontal: spacing.md }}
            >
                {t.note}
            </ThemedText>
        </View>
    );
}
