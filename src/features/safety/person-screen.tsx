import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { useTestPress } from "@/platform/test-press";
import { format } from "@shared/format";
import type { Person, Profile } from "@shared/safety";

import { openBlock, openReport } from "./actions";
import { useSafety, useSafetyState } from "./use-safety";

type Loaded = { status: "loading" | "failed" | "gone" } | { status: "ready"; profile: Profile };

/** One person of the team. `name` is what the screen before knew them by. */
export function PersonScreen({ userId, name }: { userId: string; name: string }) {
    const all = useMessages().safety;
    const t = all.person;
    const router = useRouter();
    const times = useTimes();
    const safety = useSafety();
    const state = useSafetyState();
    const data = useDataState();
    const starter = data.status === "ready" ? data.data.starter : null;
    const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
    const [busy, setBusy] = useState<"message" | "unblock" | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    const load = useCallback(() => {
        if (!safety) return () => {};
        let current = true;
        safety.person(userId).then(
            (profile) => {
                if (!current) return;
                setLoaded(profile ? { status: "ready", profile } : { status: "gone" });
            },
            () => current && setLoaded({ status: "failed" })
        );
        return () => {
            current = false;
        };
    }, [safety, userId]);
    useEffect(load, [load]);

    const known = state?.blocked.find(({ id }) => id === userId);
    const profile = loaded.status === "ready" ? loaded.profile : null;
    const person: Person = profile ?? known ?? { id: userId, name, picture: null, deleted: false };
    const shownName = person.deleted ? all.people.deleted : person.name || name;
    const mine = safety?.userId === userId;
    const blocked = state?.ids.has(userId) ?? false;
    const values = { name: shownName };

    const fail = (text: string) => {
        haptics.error();
        announce(text);
        setProblem(text);
    };

    const message = async () => {
        if (!starter || busy) return;
        setBusy("message");
        setProblem(null);
        try {
            const chatId = await starter.direct(userId);
            router.push(`/chat/${chatId}`);
        } catch {
            fail(t.noChat);
        }
        setBusy(null);
    };

    const unblock = async () => {
        if (!safety || busy) return;
        setBusy("unblock");
        setProblem(null);
        const outcome = await safety.unblock(userId);
        setBusy(null);
        if (outcome === "done") {
            haptics.success();
            announce(format(all.block.unblocked, values));
        } else {
            fail(
                outcome === "offline" ? all.block.offline : format(all.block.unblockFailed, values)
            );
        }
    };

    const report = () => {
        if (!safety) return;
        openReport({
            item: { kind: "person", teamId: safety.teamId, userId },
            title: "person",
            quote: { name: shownName, time: "", text: profile?.detail ?? "" },
            person,
        });
    };

    const rows: [string, string][] = profile
        ? [
              ...(profile.status ? [[t.status, profile.status] as [string, string]] : []),
              ...(profile.joined
                  ? [[t.joined, times.date(dateOf(profile.joined))] as [string, string]]
                  : []),
          ]
        : [];
    /** Without the server's offer nothing of report and block is shown. */
    const safe = !!state?.on && !mine && !person.deleted && loaded.status !== "gone";
    useTestPress("safety-person", safe && profile ? () => {} : null);
    useTestPress("safety-block", safe && profile ? () => openBlock(person) : null);

    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ gap: spacing.md, paddingVertical: spacing.lg }}
        >
            <Stack.Screen options={{ title: "" }} />
            <View style={{ alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md }}>
                <Avatar name={shownName} size={104} />
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    style={{ textAlign: "center" }}
                >
                    {shownName}
                </ThemedText>
                {profile?.detail ? (
                    <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                        {profile.detail}
                    </ThemedText>
                ) : null}
                {blocked ? (
                    <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                        {format(all.block.youBlocked, values)}
                    </ThemedText>
                ) : profile && !mine && !profile.deleted && starter ? (
                    <Button
                        title={t.message}
                        variant="primary"
                        busy={busy === "message"}
                        icon={
                            <SymbolView
                                name="bubble.left.and.bubble.right"
                                tintColor={colors.onAccent}
                                size={18}
                            />
                        }
                        onPress={() => void message()}
                        style={{ alignSelf: "center" }}
                    />
                ) : null}
            </View>

            {loaded.status === "loading" ? <ActivityIndicator /> : null}
            {loaded.status === "gone" || loaded.status === "failed" ? (
                <View style={{ alignItems: "center", gap: spacing.sm, padding: spacing.md }}>
                    <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                        {t[loaded.status]}
                    </ThemedText>
                    {loaded.status === "failed" ? (
                        <Button
                            title={t.retry}
                            onPress={() => {
                                setLoaded({ status: "loading" });
                                load();
                            }}
                        />
                    ) : null}
                </View>
            ) : null}

            {rows.length ? (
                <View>
                    {rows.map(([label, value], index) => (
                        <CardRow
                            key={label}
                            {...placeOf(index, rows.length)}
                            label={`${label}, ${value}`}
                        >
                            <View style={ROW}>
                                <ThemedText>{label}</ThemedText>
                                <ThemedText
                                    style={{
                                        flexGrow: 1,
                                        flexShrink: 1,
                                        textAlign: "right",
                                        color: colors.textSecondary,
                                    }}
                                >
                                    {value}
                                </ThemedText>
                            </View>
                        </CardRow>
                    ))}
                </View>
            ) : null}

            {safe ? (
                <View>
                    <CardRow first last={false} label={all.report.person} onPress={report}>
                        <View style={ROW}>
                            <ThemedText style={{ color: colors.danger }}>
                                {all.report.person}
                            </ThemedText>
                        </View>
                    </CardRow>
                    <CardRow
                        first={false}
                        last
                        label={blocked ? all.block.unblock : all.block.action}
                        busy={busy === "unblock"}
                        onPress={blocked ? () => void unblock() : () => openBlock(person)}
                    >
                        <View style={ROW}>
                            <ThemedText
                                style={{
                                    flex: 1,
                                    color: blocked ? colors.accentText : colors.danger,
                                }}
                            >
                                {blocked ? all.block.unblock : all.block.action}
                            </ThemedText>
                            {busy === "unblock" ? <ActivityIndicator /> : null}
                        </View>
                    </CardRow>
                </View>
            ) : null}

            {problem ? (
                <ThemedText
                    variant="secondary"
                    style={{ color: colors.danger, marginHorizontal: spacing.lg }}
                >
                    {problem}
                </ThemedText>
            ) : null}
        </ScrollView>
    );
}

const ROW = {
    minHeight: MIN_TOUCH + spacing.xs,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
    paddingVertical: spacing.sm,
} as const;
