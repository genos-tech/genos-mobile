import type { ReactNode } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { colors, radius, spacing } from "@/theme";

/** Something the person has to look at before the conversation goes on. */
export function Card({
    title,
    body,
    children,
}: {
    title: string;
    body: string;
    children?: ReactNode;
}) {
    return (
        <View
            style={{
                gap: spacing.sm,
                padding: spacing.md,
                borderRadius: radius.group,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <ThemedText variant="headline" accessibilityRole="header">
                {title}
            </ThemedText>
            <ThemedText variant="secondary" style={{ marginBottom: children ? spacing.xs : 0 }}>
                {body}
            </ThemedText>
            {children}
        </View>
    );
}
