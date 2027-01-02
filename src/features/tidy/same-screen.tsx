/**
 * "Compare": the two tasks and what "Mark as the same" would do, read fresh from the server,
 * before anything is changed. It names whose tasks they are.
 */
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import { pairName, type TidyPhase, type TidySame, type TidySide } from "@shared/tidy";

import { currentSame } from "./request";
import { useTidy } from "./use-tidy";
import { problemOf } from "./words";

type Read = { swapped: boolean; found: TidySame | TidyPhase };

export function TidySameScreen() {
    const t = useMessages();
    const w = t.tidy;
    const tidy = useTidy();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [line] = useState(currentSame);
    const [swapped, setSwapped] = useState(false);
    const [read, setRead] = useState<Read | null>(null);
    /** One tap counts, also while the sheet is still on its way down. */
    const picked = useRef(false);

    useEffect(() => {
        if (!line) router.back();
    }, [line, router]);
    useEffect(() => {
        if (!line || !tidy) return;
        let live = true;
        void tidy.same(line, swapped).then((found) => {
            if (live) setRead({ swapped, found });
        });
        return () => {
            live = false;
        };
    }, [tidy, line, swapped]);
    if (!line) return null;

    const current = read?.swapped === swapped ? read.found : null;
    const same = typeof current === "object" ? current : null;
    const linkOnly = same?.mode === "link_only";
    const problem =
        typeof current === "string"
            ? ["changed", "archived", "view-only"].includes(current)
                ? problemOf(w, current)
                : w.sameUnread
            : "";

    const side = (one: TidySide, tag: string, at: number) => {
        const facts = [
            one.displayId,
            format(w.comments, { n: one.comments }),
            format(w.subTasks, { n: one.subTasks }),
            one.owner,
        ]
            .filter(Boolean)
            .join(" · ");
        return (
            <CardRow
                key={one.taskId}
                {...placeOf(at, 2)}
                onSheet
                label={`${tag}. ${one.title}. ${facts}`}
            >
                <View style={{ paddingVertical: 10, gap: 2 }}>
                    {/* A label, not a thing to tap: no accent colour. */}
                    <ThemedText
                        variant="footnote"
                        style={{ fontWeight: "600", color: colors.textSecondary }}
                    >
                        {tag}
                    </ThemedText>
                    <ThemedText variant="body">{one.title}</ThemedText>
                    <ThemedText variant="footnote">{facts}</ThemedText>
                </View>
            </CardRow>
        );
    };

    const lines: string[] = [];
    if (same) {
        const name = (one: TidySide) => pairName(one, [same.keep, same.drop]);
        const kept = name(same.keep);
        const dropped = name(same.drop);
        if (same.why === "other_project") lines.push(w.linkOtherProject);
        if (same.why === "kept_finished") lines.push(format(w.linkFinished, { task: kept }));
        if (same.why === "hidden_waiting") lines.push(w.linkHidden);
        if (same.why === "would_loop") lines.push(w.linkLoop);
        const counted: [number, string, string][] = [
            [same.freed, w.freed, dropped],
            [same.subTasks, w.moveSubTasks, kept],
            [same.waiting, w.moveWaiting, kept],
            [same.blockers, w.moveBlockers, kept],
            [same.pullRequests, w.movePrs, kept],
        ];
        for (const [n, words, task] of counted) {
            if (n) lines.push(format(words, { task, n }));
        }
        lines.push(w.commentBoth);
        for (const one of [same.drop, same.keep]) {
            if (one.owner) {
                lines.push(format(w.theirs, { task: name(one), name: one.owner }));
            }
        }
    }
    return (
        <>
            <Stack.Screen options={{ title: w.sameTitle }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.chat.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <ScrollView
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={{
                    gap: spacing.md,
                    paddingTop: spacing.sm,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                {same ? (
                    <>
                        <View>
                            {side(same.drop, linkOnly ? w.linkTag : w.rejectTag, 0)}
                            {side(same.keep, linkOnly ? w.linkTag : w.keepTag, 1)}
                        </View>
                        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
                            {lines.map((words) => (
                                <ThemedText key={words} variant="footnote">
                                    {words}
                                </ThemedText>
                            ))}
                        </View>
                        <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
                            <Button
                                variant="primary"
                                title={
                                    linkOnly
                                        ? w.linkTwo
                                        : format(w.markSame, {
                                              task: same.keep.displayId || same.keep.title,
                                          })
                                }
                                onPress={() => {
                                    if (picked.current) return;
                                    picked.current = true;
                                    router.back();
                                    void tidy?.mark(line, same);
                                }}
                            />
                            {same.keep.status !== "Closed" ? (
                                <Button
                                    variant="link"
                                    title={w.swap}
                                    onPress={() => setSwapped((was) => !was)}
                                />
                            ) : null}
                        </View>
                    </>
                ) : problem ? (
                    <ThemedText
                        accessibilityRole="alert"
                        variant="secondary"
                        style={{ textAlign: "center", padding: spacing.lg }}
                    >
                        {problem}
                    </ThemedText>
                ) : (
                    <View style={{ gap: spacing.sm, padding: spacing.lg }}>
                        <ActivityIndicator color={colors.textSecondary} />
                        <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                            {w.sameReading}
                        </ThemedText>
                    </View>
                )}
            </ScrollView>
        </>
    );
}
