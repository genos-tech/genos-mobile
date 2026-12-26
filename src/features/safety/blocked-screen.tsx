import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { useTestPress } from "@/platform/test-press";
import { useLanguage, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, spacing, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { Blocked } from "@shared/safety";

import { useSafety, useSafetyState } from "./use-safety";

/** Whom this person blocked. The list on the device shows without a network. */
export function BlockedScreen() {
    const all = useMessages().safety;
    const t = all.people;
    const large = useLargeText();
    const language = useLanguage();
    const safety = useSafety();
    const state = useSafetyState();
    /** One at a time. */
    const [busy, setBusy] = useState<string | null>(null);
    const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);

    const unblock = async ({ id, name }: Blocked) => {
        if (!safety || busy) return;
        setBusy(id);
        setProblem(null);
        const outcome = await safety.unblock(id);
        setBusy(null);
        if (outcome === "done") {
            haptics.success();
            return announce(format(all.block.unblocked, { name }));
        }
        const text =
            outcome === "offline" ? all.block.offline : format(all.block.unblockFailed, { name });
        haptics.error();
        announce(text);
        setProblem({ id, text });
    };

    const list = state?.list ?? "loading";
    const people = state?.blocked ?? [];
    useTestPress("safety-blocked", list === "ready" ? () => {} : null);

    return (
        <>
            <Stack.Screen options={{ title: t.title }} />
            <SheetClose />
            <FlatList
                data={people}
                keyExtractor={(person) => person.id}
                contentInsetAdjustmentBehavior="automatic"
                style={{ backgroundColor: colors.grouped }}
                contentContainerStyle={{ paddingVertical: spacing.md }}
                extraData={[busy, problem]}
                ListEmptyComponent={
                    <EmptyPlace>
                        {list === "ready" ? (
                            <Message icon="nosign" title={t.none} />
                        ) : list === "failed" ? (
                            <Message icon="exclamationmark.circle" title={t.failed}>
                                <Button title={t.retry} onPress={() => void safety?.refresh()} />
                            </Message>
                        ) : (
                            <ActivityIndicator />
                        )}
                    </EmptyPlace>
                }
                renderItem={({ item, index }) => {
                    const name = item.deleted ? t.deleted : item.name;
                    // As on a person's page. The long form breaks in the middle in Japanese.
                    const since = format(t.since, {
                        date: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                            item.since
                        ),
                    });
                    return (
                        <CardRow {...placeOf(index, people.length)} indent={52}>
                            {/* At large text one under the other: beside each other they would
                                break a name into single letters. */}
                            <View
                                style={{
                                    flexDirection: large ? "column" : "row",
                                    alignItems: large ? "flex-start" : "center",
                                    gap: large ? spacing.sm : spacing.md,
                                    paddingVertical: spacing.sm,
                                }}
                            >
                                <Avatar name={name} size={40} />
                                <View style={large ? undefined : { flex: 1 }}>
                                    <ThemedText>{name}</ThemedText>
                                    <ThemedText variant="footnote">{since}</ThemedText>
                                </View>
                                <Button
                                    title={all.block.unblock}
                                    accessibilityHint={format(all.block.unblockName, { name })}
                                    variant="link"
                                    busy={busy === item.id}
                                    disabled={busy !== null && busy !== item.id}
                                    onPress={() => void unblock(item)}
                                />
                            </View>
                            {problem?.id === item.id ? (
                                <ThemedText
                                    variant="footnote"
                                    style={{ color: colors.danger, paddingBottom: spacing.sm }}
                                >
                                    {problem.text}
                                </ThemedText>
                            ) : null}
                        </CardRow>
                    );
                }}
            />
        </>
    );
}
