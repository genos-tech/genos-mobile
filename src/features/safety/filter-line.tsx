/** "Not sent: a word that isn't allowed", above the field that holds what was written. */
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, spacing, useIconScale } from "@/theme";
import { type Refusal, refusalLine, refusalOf, type Refusals } from "@shared/refusal";

const never = () => () => {};

/** For what a field sends itself and waits for, such as an edit or a comment. */
export function useFilterNotice(action: "sent" | "saved") {
    const words = useMessages().safety.filter;
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const clear = useCallback(() => setRefusal(null), []);
    /** True when the error is the content filter's, which this line then says. */
    const show = useCallback((error: unknown) => {
        const found = refusalOf(error);
        if (!found) return false;
        setRefusal(found);
        return true;
    }, []);
    return { text: refusal && refusalLine(words, action, refusal), show, clear };
}

/** For what leaves a field at once and is answered later: a message of a chat or a thread. */
export function useRefusedLine(refusals: Refusals | undefined, field: string): string | null {
    const words = useMessages().safety.filter;
    const refusal = useSyncExternalStore(
        refusals?.subscribe ?? never,
        () => refusals?.get(field) ?? null
    );
    if (!refusal) return null;
    const file = refusal.kind === "file" || refusal.kind === "cropped";
    return refusalLine(words, file ? "added" : "sent", refusal);
}

export function FilterLine({ text }: { text: string | null | undefined }) {
    const scale = useIconScale();
    useEffect(() => {
        if (!text) return;
        haptics.error();
        announce(text);
    }, [text]);
    if (!text) return null;
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: spacing.sm,
                padding: spacing.sm,
                borderRadius: spacing.md,
                borderCurve: "continuous",
                backgroundColor: colors.raised,
            }}
        >
            <SymbolView
                name="exclamationmark.triangle.fill"
                tintColor={colors.danger}
                size={17 * scale}
            />
            <ThemedText variant="footnote" style={{ flex: 1, color: colors.danger }}>
                {text}
            </ThemedText>
        </View>
    );
}
