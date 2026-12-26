/** A direct chat with a person this person blocked, and the way to that person's page. */
import { type ReactNode, useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { type Chat, ChatKind } from "@shared/chats";
import { format } from "@shared/format";

import { openPerson } from "@/features/people/open-person";
import { showToast } from "./toast";
import { useSafety, useSafetyState } from "./use-safety";

export interface Partner {
    id: string;
    name: string;
}

/** The other person of a direct chat, while report and block is on; null for every other chat. */
export function usePartner(
    chat: Chat | null | undefined
): (Partner & { blocked: boolean }) | null {
    const safety = useSafety();
    const state = useSafetyState();
    if (!state?.on || chat?.kind !== ChatKind.direct) return null;
    const { userId, userName } = (chat.dmPartner ?? {}) as { userId?: string; userName?: string };
    if (!userId || userId === safety?.userId) return null;
    return { id: userId, name: userName ?? "", blocked: state.ids.has(userId) };
}

/** The name in the bar leads to the person's page. Elsewhere it is only the name. */
export function OpensPerson({
    person,
    children,
}: {
    person: Partner | null;
    children: ReactNode;
}) {
    const t = useMessages().safety.person;
    if (!person) return children;
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={format(t.open, { name: person.name })}
            onPress={() => openPerson(person.id, person.name)}
        >
            {children}
        </Press>
    );
}

/** In place of the message field. */
export function BlockedBar({ person }: { person: Partner }) {
    const t = useMessages().safety.block;
    const safety = useSafety();
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const values = { name: person.name };

    const unblock = async () => {
        if (!safety || busy) return;
        setBusy(true);
        setProblem(null);
        const outcome = await safety.unblock(person.id);
        if (outcome === "done") {
            haptics.success();
            // The bar is gone with this: the line over the screen says it.
            return showToast({ tone: "done", text: format(t.unblocked, values) });
        }
        const said = outcome === "offline" ? t.offline : format(t.unblockFailed, values);
        haptics.error();
        announce(said);
        setProblem(said);
        setBusy(false);
    };

    return (
        <View style={{ gap: spacing.xs, padding: spacing.md }}>
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: spacing.md,
                    minHeight: MIN_TOUCH,
                }}
            >
                <ThemedText variant="secondary" style={{ flexShrink: 1 }}>
                    {format(t.youBlocked, values)}
                </ThemedText>
                <Button title={t.unblock} disabled={busy} onPress={() => void unblock()} />
            </View>
            {problem ? (
                <ThemedText
                    variant="footnote"
                    style={{ color: colors.danger, textAlign: "center" }}
                >
                    {problem}
                </ThemedText>
            ) : null}
        </View>
    );
}
