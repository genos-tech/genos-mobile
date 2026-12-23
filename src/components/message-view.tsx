import type { ReactNode } from "react";
import { ScrollView } from "react-native";

import { colors, spacing } from "@/theme";

import { sawLayout, useDiagnosis } from "@/platform/diagnosis";

import { ThemedText } from "./themed-text";

/**
 * A screen that only has something to say: empty, not found, failed. It scrolls, so very large
 * text never pushes a button out of reach.
 */
export function MessageView({
    title,
    body,
    children,
    onLayout,
}: {
    title: string;
    body?: string;
    children?: ReactNode;
    onLayout?: () => void;
}) {
    const ref = useDiagnosis();
    return (
        <ScrollView
            ref={ref}
            onLayout={() => {
                sawLayout("3-scroll-view");
                onLayout?.();
            }}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.background }}
            contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                alignItems: "center",
                gap: spacing.sm,
                padding: spacing.lg,
            }}
        >
            <ThemedText
                variant="headline"
                onLayout={() => sawLayout("4-title")}
                accessibilityRole="header"
                style={{ textAlign: "center" }}
            >
                {title}
            </ThemedText>
            {body ? (
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {body}
                </ThemedText>
            ) : null}
            {children}
        </ScrollView>
    );
}
