/** A project's name in a bar, which opens the project's page. */
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH } from "@/theme";

const openProfile = (id: number) => router.push(`/project/${id}/profile`);

/** Makes what a bar shows of a project open its page; anything else is left as it is. */
export function OpensProject({
    id,
    name,
    children,
}: {
    /** Null when the bar is not about a project. */
    id: number | null;
    name: string;
    children: ReactNode;
}) {
    const t = useMessages();
    if (id === null) return children;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityHint={t.project.about}
            onPress={() => openProfile(id)}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <View style={{ flexShrink: 1 }}>{children}</View>
            {/* Says that the name opens something. */}
            <SymbolView name="chevron.forward" size={11} tintColor={colors.textTertiary} />
        </Pressable>
    );
}

export function ProjectTitle({ id, name }: { id: number; name: string }) {
    return (
        <OpensProject id={id} name={name}>
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
        </OpensProject>
    );
}
