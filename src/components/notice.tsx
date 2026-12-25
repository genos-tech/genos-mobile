import type { ReactNode } from "react";
import { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";

import { colors, radius, spacing } from "@/theme";

import { LineSymbol } from "./line-symbol";
import { ThemedText } from "./themed-text";

/** Something the person has to know before they go on. VoiceOver says it when it appears. */
export function Notice({
    text,
    kind,
    children,
}: {
    text: string;
    kind: "error" | "info";
    children?: ReactNode;
}) {
    useEffect(() => {
        AccessibilityInfo.announceForAccessibility(text);
    }, [text]);
    return (
        <View
            style={{
                gap: spacing.xs,
                padding: spacing.md,
                borderRadius: radius.card,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
                <LineSymbol
                    name={kind === "error" ? "exclamationmark.circle.fill" : "info.circle.fill"}
                    size={20}
                    tintColor={kind === "error" ? colors.danger : colors.info}
                />
                <ThemedText variant="secondary" style={{ flex: 1, color: colors.text }}>
                    {text}
                </ThemedText>
            </View>
            {children}
        </View>
    );
}
