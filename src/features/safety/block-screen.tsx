import { useRouter } from "expo-router";
import { type SymbolViewProps } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";

import { doneWithBlock, toBlock } from "./actions";
import { useSafety } from "./use-safety";

/** Says what a block does before it is made. */
export function BlockScreen() {
    const t = useMessages().safety.block;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const safety = useSafety();
    const [person] = useState(toBlock);
    useEffect(() => doneWithBlock, []);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);
    const values = { name: person?.name ?? "" };

    const block = async () => {
        if (!safety || !person || busy) return;
        setBusy(true);
        setProblem(null);
        const outcome = await safety.block(person);
        if (outcome === "done") {
            haptics.success();
            announce(format(t.blocked, values));
            if (here.current) router.back();
            return;
        }
        const text = t[outcome];
        haptics.error();
        // The sheet is gone, and the person believes that they are blocked.
        if (!here.current) return Alert.alert(format(t.title, values), text);
        setBusy(false);
        setProblem(text);
        announce(text);
    };

    const effects: [SymbolViewProps["name"], string][] = [
        ["bubble.left.and.bubble.right", t.noMessages],
        ["bell.slash", t.noNotices],
        ["rectangle.compress.vertical", t.folded],
    ];

    return (
        <ScrollView
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: spacing.lg,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
            }}
        >
            <View style={{ gap: spacing.md, paddingHorizontal: ROW_START }}>
                <ThemedText variant="title" accessibilityRole="header">
                    {format(t.title, values)}
                </ThemedText>
                {effects.map(([icon, text]) => (
                    <View
                        key={text}
                        accessible
                        style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
                    >
                        <LineSymbol name={icon} tintColor={colors.textSecondary} size={22} />
                        <ThemedText style={{ flex: 1 }}>{text}</ThemedText>
                    </View>
                ))}
                <ThemedText variant="secondary">{format(t.notTold, values)}</ThemedText>
            </View>
            {problem ? (
                <ThemedText variant="secondary" style={{ color: colors.danger }}>
                    {problem}
                </ThemedText>
            ) : null}
            <Button
                title={t.action}
                variant="destroy"
                busy={busy}
                disabled={!safety || !person}
                onPress={() => void block()}
            />
            <Button title={t.cancel} variant="link" onPress={() => router.back()} />
        </ScrollView>
    );
}
