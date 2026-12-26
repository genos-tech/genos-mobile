/** Report and block on a person's page. Nothing of it while the server has them off. */
import { useState } from "react";
import { View } from "react-native";

import { ActionRow } from "@/components/profile";
import { placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";

import { openBlock, openReport } from "./actions";
import { useSafety, useSafetyState } from "./use-safety";

/** Under the person's name, once they are blocked. */
export function YouBlocked({ userId, name }: { userId: string; name: string }) {
    const t = useMessages().safety.block;
    if (!useSafetyState()?.ids.has(userId)) return null;
    return (
        <ThemedText
            variant="secondary"
            style={{ textAlign: "center", marginHorizontal: spacing.lg }}
        >
            {format(t.youBlocked, { name })}
        </ThemedText>
    );
}

export function PersonSafety({
    userId,
    name,
    detail,
    picture,
}: {
    userId: string;
    name: string;
    /** Their job title and team, quoted in a report of them. */
    detail: string;
    /** The stored path, "" for none. */
    picture: string;
}) {
    const t = useMessages().safety;
    const safety = useSafety();
    const state = useSafetyState();
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const on = !!state?.on;
    const blocked = state?.ids.has(userId) ?? false;
    const person = { id: userId, name, picture: picture || null, deleted: false };
    useTestPress("safety-person", on ? () => {} : null);
    useTestPress("safety-block", on ? () => openBlock(person) : null);
    if (!safety || !on) return null;

    const report = () =>
        openReport({
            item: { kind: "person", teamId: safety.teamId, userId },
            title: "person",
            quote: { name, time: "", text: detail },
            person,
        });

    const unblock = async () => {
        if (busy) return;
        setBusy(true);
        setProblem(null);
        const outcome = await safety.unblock(userId);
        setBusy(false);
        if (outcome === "done") {
            haptics.success();
            return announce(format(t.block.unblocked, { name }));
        }
        const text =
            outcome === "offline" ? t.block.offline : format(t.block.unblockFailed, { name });
        haptics.error();
        announce(text);
        setProblem(text);
    };

    return (
        <View style={{ gap: spacing.sm }}>
            <View>
                <ActionRow
                    place={placeOf(0, 2)}
                    icon="exclamationmark.bubble"
                    text={t.report.person}
                    color="danger"
                    onPress={report}
                />
                <ActionRow
                    place={placeOf(1, 2)}
                    icon="nosign"
                    text={blocked ? t.block.unblock : t.block.action}
                    color={blocked ? "accentText" : "danger"}
                    busy={busy}
                    onPress={blocked ? () => void unblock() : () => openBlock(person)}
                />
            </View>
            {problem ? (
                <ThemedText
                    variant="secondary"
                    style={{ color: colors.danger, marginHorizontal: spacing.lg }}
                >
                    {problem}
                </ThemedText>
            ) : null}
        </View>
    );
}
