/** A direct chat with a person this person blocked. */
import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import type { ChatProfile } from "@shared/chat-profile";
import { type Chat, ChatKind } from "@shared/chats";
import { format } from "@shared/format";

import { showToast } from "./toast";
import { useSafety, useSafetyState } from "./use-safety";

export interface Partner {
    id: string;
    name: string;
}

/** The other person of a direct chat, while report and block is on; null for every other chat. */
export function usePartner(
    chat: Chat | null | undefined,
    /** Of a chat that is not in the list: a new one, or one that was archived. */
    unlisted?: ChatProfile | null
): (Partner & { blocked: boolean }) | null {
    const safety = useSafety();
    const state = useSafetyState();
    if (!state?.on || (chat ?? unlisted)?.kind !== ChatKind.direct) return null;
    const { userId, userName } = (
        chat
            ? (chat.dmPartner ?? {})
            : { userId: unlisted?.partner?.userId, userName: unlisted?.partner?.name }
    ) as { userId?: string; userName?: string };
    if (!userId || userId === safety?.userId) return null;
    return { id: userId, name: userName ?? "", blocked: state.ids.has(userId) };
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
        if (safety.hasEnded()) return;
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
