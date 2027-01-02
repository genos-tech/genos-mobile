/** What was decided in this team, newest first. A tap opens the note with the reasons. */
import { Stack, useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { CardRow, placeOf, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { appName } from "@/features/agent-work/rows";
import { retryData, useDataState } from "@/features/data/data";
import { openScreen } from "@/features/links/open-address";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useMessages } from "@/i18n";
import { type Times, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { type Decision, type DecisionPage, joinRows } from "@shared/decisions";

type State = { page: DecisionPage | null; failed: boolean };

export function DecisionsScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const state = useDataState();
    const decisions = state.status === "ready" ? state.data.decisions : null;
    const [{ page, failed }, setState] = useState<State>({ page: null, failed: false });
    const [pulled, setPulled] = useState(false);

    /** How many rows are shown: read that far again, so that the place in a long list stays. */
    const shown = useRef(0);
    useEffect(() => {
        shown.current = page?.rows.length ?? 0;
    }, [page]);
    const load = useCallback(async () => {
        if (!decisions) return;
        try {
            let read = await decisions.read();
            while (read.next !== null && read.rows.length < shown.current) {
                const further = await decisions.read(read.next);
                read = { rows: joinRows(read.rows, further.rows), next: further.next };
            }
            setState({ page: read, failed: false });
        } catch {
            const kept = await decisions.kept().catch(() => null);
            setState((now) => ({ page: now.page ?? kept, failed: true }));
        }
    }, [decisions]);
    // Read again when the screen is back in front: a note may have been changed.
    useFocusEffect(
        useCallback(() => {
            void load();
        }, [load])
    );
    useEffect(() => {
        if (page) onReady?.();
    }, [page, onReady]);

    const more = () => {
        const next = page?.next;
        if (!decisions || failed || next === null || next === undefined) return;
        decisions.read(next).then(
            (read) =>
                setState((now) => {
                    // Asked for twice, or read anew meanwhile.
                    if (now.page?.next !== next) return now;
                    const rows = joinRows(now.page.rows, read.rows);
                    return { ...now, page: { rows, next: read.next } };
                }),
            // The end of the list asks again.
            () => {}
        );
    };
    const retry = () => {
        if (!decisions) return retryData();
        setState((now) => ({ ...now, failed: false }));
        void load();
    };
    const rows = page?.rows ?? [];
    return (
        <>
            <Stack.Screen options={{ title: t.notes.decisions.title }} />
            <FlatList
                data={rows}
                keyExtractor={(row) => `${row.kind}:${row.noteId}`}
                renderItem={({ item, index }) => (
                    <DecisionLine
                        decision={item}
                        times={times}
                        today={today}
                        {...placeOf(index, rows.length)}
                    />
                )}
                contentInsetAdjustmentBehavior="automatic"
                style={[{ backgroundColor: colors.grouped }, unmirrored]}
                contentContainerStyle={[{ paddingBottom: spacing.lg }, rightToLeftContent]}
                onEndReached={more}
                onEndReachedThreshold={0.6}
                refreshControl={
                    <RefreshControl
                        refreshing={pulled}
                        onRefresh={() => {
                            setPulled(true);
                            void load().finally(() => setPulled(false));
                        }}
                    />
                }
                ListHeaderComponent={
                    rows.length ? (
                        <View
                            style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.xs }}
                        >
                            {failed ? (
                                <View style={{ flexDirection: "row" }}>
                                    <Pill grouped icon="wifi.slash" text={t.notes.decisions.old} />
                                </View>
                            ) : null}
                        </View>
                    ) : undefined
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {failed && !page ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.notes.failed.title}
                                body={t.notes.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : page ? (
                            <Message
                                icon="checkmark.seal"
                                title={t.notes.decisions.empty}
                                body={t.notes.decisions.emptyBody}
                            />
                        ) : (
                            <TaskSkeleton rows={5} screen />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}

const DecisionLine = memo(function DecisionLine({
    decision,
    times,
    today,
    first,
    last,
}: Place & { decision: Decision; times: Times; today: number }) {
    const t = useMessages();
    const { by, why, at, projectName, replaced } = decision;
    const who = !by
        ? ""
        : "name" in by
          ? by.name
          : (appName(by.app, t.agentWork) ?? t.agentWork.otherApp);
    const title = decision.title || t.notes.untitled;
    const facts = [who, at ? times.moment(at, today) : "", projectName]
        .filter(Boolean)
        .join(" · ");
    const changed = replaced ? t.notes.decisions.replaced : "";
    return (
        <CardRow
            first={first}
            last={last}
            label={[title, why, facts, changed].filter(Boolean).join(". ")}
            onPress={() =>
                openScreen({ screen: "note", id: decision.noteId, kind: decision.kind })
            }
            style={{ gap: 2, paddingVertical: 11 }}
        >
            <ThemedText
                numberOfLines={3}
                style={{ fontWeight: "500", color: replaced ? colors.textSecondary : colors.text }}
            >
                {title}
            </ThemedText>
            {why ? (
                <ThemedText variant="secondary" numberOfLines={2}>
                    {why}
                </ThemedText>
            ) : null}
            <ThemedText variant="footnote">
                {[changed, facts].filter(Boolean).join(" · ")}
            </ThemedText>
        </CardRow>
    );
});
