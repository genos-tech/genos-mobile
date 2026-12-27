/** Report and block on a person's page. Nothing of it while the server has them off. */
import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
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

/** Whether this person is blocked, while report and block is on. */
export function useIsBlocked(userId: string): boolean {
    const state = useSafetyState();
    return !!state?.on && state.ids.has(userId);
}

/** The big button on the page of a blocked person: what one comes there for. */
export function UnblockButton({ userId, name }: { userId: string; name: string }) {
    const t = useMessages().safety.block;
    const safety = useSafety();
    const blocked = useIsBlocked(userId);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    if (!safety || !blocked) return null;

    const unblock = async () => {
        if (busy) return;
        setBusy(true);
        setProblem(null);
        const outcome = await safety.unblock(userId);
        setBusy(false);
        if (outcome === "done") {
            haptics.success();
            return announce(format(t.unblocked, { name }));
        }
        const text = outcome === "offline" ? t.offline : format(t.unblockFailed, { name });
        haptics.error();
        announce(text);
        setProblem(text);
    };

    return (
        <View style={{ alignItems: "center", gap: spacing.sm }}>
            <Button
                title={t.unblock}
                variant="primary"
                busy={busy}
                onPress={() => void unblock()}
            />
            {problem ? (
                <ThemedText
                    variant="secondary"
                    style={{
                        color: colors.danger,
                        textAlign: "center",
                        marginHorizontal: spacing.lg,
                    }}
                >
                    {problem}
                </ThemedText>
            ) : null}
        </View>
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
    const blocked = useIsBlocked(userId);
    const on = !!state?.on;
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

    // Taking a block back is the page's big button, so only the block is a row.
    const rows = blocked ? 1 : 2;
    return (
        <View>
            <ActionRow
                place={placeOf(0, rows)}
                icon="exclamationmark.bubble"
                text={t.report.person}
                color="danger"
                onPress={report}
            />
            {blocked ? null : (
                <ActionRow
                    place={placeOf(1, rows)}
                    icon="nosign"
                    text={t.block.action}
                    color="danger"
                    onPress={() => openBlock(person)}
                />
            )}
        </View>
    );
}
