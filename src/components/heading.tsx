import type { ComponentRef, ReactNode, Ref } from "react";
import { View } from "react-native";

import { colors, spacing } from "@/theme";

import { ThemedText } from "./themed-text";

/** Names a part of a screen, with how many there are when that says something. */
export function Heading({
    text,
    count,
    action,
    ref,
}: {
    /** For a screen reader that is taken here. */
    ref?: Ref<ComponentRef<typeof View>>;
    text: string;
    /** 0 is not shown. */
    count: number | string;
    /** A small button for the whole part, at the end of the line. */
    action?: ReactNode;
}) {
    const heading = (
        <View
            ref={ref}
            accessible
            accessibilityRole="header"
            accessibilityLabel={count ? `${text}, ${count}` : text}
            style={{ flexDirection: "row", alignItems: "baseline", gap: 7, flexShrink: 1 }}
        >
            {/* A long name takes a second line, and is not cut at the edge. */}
            <ThemedText variant="title3" style={{ flexShrink: 1 }}>
                {text}
            </ThemedText>
            {count ? (
                <ThemedText
                    style={{
                        color: colors.textTertiary,
                        fontWeight: "500",
                        fontVariant: ["tabular-nums"],
                    }}
                >
                    {count}
                </ThemedText>
            ) : null}
        </View>
    );
    return (
        <View
            style={{
                flexDirection: "row",
                // At a large text size the button goes under the name.
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                paddingTop: action ? spacing.xs : 14,
                paddingHorizontal: spacing.md,
                paddingBottom: action ? 0 : spacing.sm,
            }}
        >
            {heading}
            {/* Its words end where the cards do; the room to touch goes on into the margin. */}
            {action ? <View style={{ marginHorizontal: -spacing.sm }}>{action}</View> : null}
        </View>
    );
}
