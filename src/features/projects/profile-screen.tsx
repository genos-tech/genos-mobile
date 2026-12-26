/** What a project is and who is in it. Read only: it is changed on the web. */
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { LineSymbol } from "@/components/line-symbol";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { retryData, useDataState } from "@/features/data/data";
import { useLanguage, useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { colors, icons, spacing, useLargeText } from "@/theme";
import { format } from "@shared/format";
import type { ProfileAnswer } from "@shared/project-profile";

const PICTURE = 84;
const FACE = 36;
const GAP = 12;
/** A Monday, so day `i` of the week is this plus `i - 1`. */
const MONDAY = Date.UTC(2024, 0, 1);

interface Read {
    /** Null while there is nothing to show. */
    answer: ProfileAnswer | null;
    /** The server was asked and could not be reached: what is shown is what was kept. */
    failed: boolean;
}

function useProfile(id: number) {
    const state = useDataState();
    const profiles = state.status === "ready" ? state.data.projectProfiles : null;
    const [read, setRead] = useState<Read>({ answer: null, failed: false });
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!profiles) return;
        let over = false;
        const show = (answer: ProfileAnswer | null, failed: boolean) => {
            if (!over) setRead((was) => ({ answer: answer ?? was.answer, failed }));
        };
        void (async () => {
            const kept = await profiles.kept(id).catch(() => null);
            if (kept) show(kept, false);
            try {
                show(await profiles.load(id), false);
            } catch (error) {
                log.warn("project.profile_failed", { name: (error as Error).name });
                show(null, true);
            }
        })();
        return () => void (over = true);
    }, [profiles, id, attempt]);
    const retry = useCallback(() => {
        if (!profiles) return retryData();
        setRead((was) => ({ ...was, failed: false }));
        setAttempt((n) => n + 1);
    }, [profiles]);
    return { ...read, failed: read.failed || state.status === "failed", retry };
}

export function ProjectProfileScreen({ id, onReady }: { id: number; onReady?: () => void }) {
    const t = useMessages();
    const language = useLanguage();
    const large = useLargeText();
    const { answer, failed, retry } = useProfile(id);
    const profile = answer === "gone" ? null : answer;

    useEffect(() => {
        if (profile) onReady?.();
    }, [profile, onReady]);

    const weekday = (day: number) =>
        new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" }).format(
            MONDAY + (day - 1) * 86_400_000
        );
    const details = profile
        ? [
              profile.code && { name: t.project.code, value: profile.code },
              {
                  name: t.project.workingDays,
                  value: profile.workingDays.map(weekday).join(t.project.between),
              },
              profile.created && {
                  name: t.project.created,
                  // It may be years back, so with its year.
                  value: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(
                      profile.created
                  ),
              },
              profile.labels.length && {
                  name: t.project.tags,
                  value: profile.labels.map((one) => one.name).join(t.project.between),
              },
          ].filter((one) => !!one)
        : [];

    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ paddingBottom: spacing.lg }}
        >
            <Stack.Screen options={{ title: t.project.title }} />
            {answer === "gone" ? (
                <EmptyPlace>
                    <Message
                        icon={icons.task}
                        title={t.tasks.projectGone.title}
                        body={t.tasks.projectGone.body}
                    />
                </EmptyPlace>
            ) : !profile ? (
                <EmptyPlace>
                    {failed ? (
                        <Message
                            icon="exclamationmark.circle"
                            title={t.tasks.failed.title}
                            body={t.tasks.failed.body}
                        >
                            <Button title={t.error.retry} onPress={retry} />
                        </Message>
                    ) : (
                        <ActivityIndicator
                            accessibilityLabel={t.project.loading}
                            style={{ marginTop: spacing.lg * 4 }}
                        />
                    )}
                </EmptyPlace>
            ) : (
                <>
                    {failed ? (
                        <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                            <Pill grouped icon="wifi.slash" text={t.project.old} />
                        </View>
                    ) : null}
                    <View
                        style={{
                            alignItems: "center",
                            gap: spacing.sm,
                            paddingTop: spacing.md,
                            paddingHorizontal: spacing.md,
                        }}
                    >
                        <Avatar name={profile.name} kind="project" size={PICTURE} projectId={id} />
                        <ThemedText
                            variant="title3"
                            accessibilityRole="header"
                            style={{ textAlign: "center" }}
                        >
                            {profile.name}
                        </ThemedText>
                        {profile.isPrivate ? (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                <LineSymbol
                                    name="lock.fill"
                                    size={13}
                                    tintColor={colors.textSecondary}
                                />
                                <ThemedText variant="secondary">{t.project.private}</ThemedText>
                            </View>
                        ) : null}
                    </View>

                    <Heading text={t.project.members} count={profile.members.length} />
                    {profile.members.map((member, index) => {
                        const role = t.project.roles[member.role];
                        return (
                            <CardRow
                                key={member.userId}
                                {...placeOf(index, profile.members.length)}
                                indent={FACE + GAP}
                                label={[member.name, role, member.team].filter(Boolean).join(", ")}
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: GAP,
                                    paddingVertical: 9,
                                }}
                            >
                                <Avatar
                                    name={member.name}
                                    size={FACE}
                                    userId={member.userId}
                                    path={member.picture}
                                />
                                <View
                                    style={{
                                        flex: 1,
                                        flexDirection: large ? "column" : "row",
                                        alignItems: large ? "flex-start" : "center",
                                        gap: large ? 0 : spacing.sm,
                                    }}
                                >
                                    <View style={{ flex: large ? undefined : 1 }}>
                                        <ThemedText>{member.name}</ThemedText>
                                        {member.team ? (
                                            <ThemedText variant="footnote">
                                                {format(t.project.from, { team: member.team })}
                                            </ThemedText>
                                        ) : null}
                                    </View>
                                    <ThemedText variant="secondary">{role}</ThemedText>
                                </View>
                            </CardRow>
                        );
                    })}

                    <Heading text={t.project.details} count={0} />
                    {details.map((detail, index) => (
                        <CardRow
                            key={detail.name}
                            {...placeOf(index, details.length)}
                            label={`${detail.name}, ${detail.value}`}
                            style={{
                                flexDirection: large ? "column" : "row",
                                justifyContent: "space-between",
                                gap: spacing.sm,
                                paddingVertical: 11,
                            }}
                        >
                            <ThemedText>{detail.name}</ThemedText>
                            <ThemedText
                                variant="secondary"
                                style={{ flexShrink: 1, textAlign: large ? "left" : "right" }}
                            >
                                {detail.value}
                            </ThemedText>
                        </CardRow>
                    ))}
                </>
            )}
        </ScrollView>
    );
}
