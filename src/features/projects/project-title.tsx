/** A project's name in a bar, which opens the project's page. */
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useBarRoom } from "@/components/bar-room";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH } from "@/theme";

/** Of a project's tasks: one button before the title, and three after it. */
const TASK_BUTTONS = 232;

const openProfile = (id: number) => router.push(`/project/${id}/profile`);

/** Makes what a bar shows of a project open its page; anything else is left as it is. */
export function OpensProject({
    id,
    name,
    buttons,
    children,
}: {
    /** Null when the bar is not about a project. */
    id: number | null;
    name: string;
    /** The room of the bar's buttons, where there are more than one on each side. */
    buttons?: number;
    children: ReactNode;
}) {
    const t = useMessages();
    const maxWidth = useBarRoom(buttons);
    if (id === null) return children;
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityHint={t.project.about}
            onPress={() => openProfile(id)}
            style={{
                maxWidth,
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
            }}
        >
            <View style={{ flexShrink: 1 }}>{children}</View>
            {/* Says that the name opens something. */}
            <SymbolView name="chevron.forward" size={11} tintColor={colors.textTertiary} />
        </Press>
    );
}

export function ProjectTitle({ id, name }: { id: number; name: string }) {
    return (
        <OpensProject id={id} name={name} buttons={TASK_BUTTONS}>
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
        </OpensProject>
    );
}
