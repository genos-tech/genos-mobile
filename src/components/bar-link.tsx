/** What a bar says of a thing, as the way to the page of that thing. */
import { type Href, router } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { View } from "react-native";

import { colors, MIN_TOUCH } from "@/theme";

import { useBarRoom } from "./bar-room";
import { Press } from "./press";

export function BarLink({
    to,
    name,
    hint,
    buttons,
    after,
    children,
}: {
    to: Href;
    name: string;
    /** What it opens, for a screen reader. */
    hint: string;
    /** The room of the bar's buttons, where there are more than one on each side. */
    buttons?: number;
    /** A mark right after the name, which the name makes room for. */
    after?: ReactNode;
    children: ReactNode;
}) {
    const maxWidth = useBarRoom(buttons);
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityHint={hint}
            onPress={() => router.push(to)}
            style={{
                maxWidth,
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
            }}
        >
            <View style={{ flexShrink: 1 }}>{children}</View>
            {after}
            {/* Says that the name opens something. */}
            <SymbolView name="chevron.forward" size={11} tintColor={colors.textTertiary} />
        </Press>
    );
}
