import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { useSize } from "@/platform/size";
import { colors, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

interface MessageProps {
    icon?: SymbolViewProps["name"];
    title: string;
    body?: string;
    children?: ReactNode;
}

/** Says something in the middle of a screen that has nothing else to show. */
export function Message({ icon, title, body, children }: MessageProps) {
    return (
        <View
            style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                gap: spacing.sm,
                padding: spacing.lg,
            }}
        >
            {icon ? <SymbolView name={icon} tintColor={colors.textTertiary} size={52} /> : null}
            <ThemedText
                variant="headline"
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
        </View>
    );
}

/**
 * A whole screen that only has something to say: empty, not found, failed. It scrolls, so very
 * large text never pushes a button out of reach.
 */
export function MessageView({
    onLayout,
    onSheet,
    ...message
}: MessageProps & {
    onLayout?: () => void;
    /** A sheet stands out from the screen under it, also in the dark. */
    onSheet?: boolean;
}) {
    const size = useSize(onLayout);
    return (
        <ScrollView
            {...size}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: onSheet ? colors.raised : colors.background }}
            contentContainerStyle={{ flexGrow: 1 }}
        >
            <Message {...message} />
        </ScrollView>
    );
}
