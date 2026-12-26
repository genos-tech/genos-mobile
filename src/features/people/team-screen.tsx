/** The team that is open: its picture, its name and its people. It is changed on the web. */
import { Stack } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { DetailRow, HEAD_PICTURE, PersonRow, ProfileHead } from "@/components/profile";
import { placeOf } from "@/components/rows";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import type { TeamPerson } from "@shared/profile-pictures";

import { openPerson } from "./open-person";
import { useTeam, useTeamPeople } from "./use-people";

const keyOf = (person: TeamPerson) => person.userId;

export function TeamScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const words = t.team;
    const language = useLanguage();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const { team, state, retry } = useTeam();
    const everyone = useTeamPeople();
    const people = useMemo(
        () =>
            [...everyone.values()]
                // Someone of another team works with this one and is not in it.
                .filter((one) => !one.team)
                .sort((a, b) => a.name.localeCompare(b.name, language)),
        [everyone, language]
    );
    const ready = !!team && !!people.length;
    // What was kept is there at once; before that, a moment of nothing is no reason for a wheel.
    const [waited, setWaited] = useState(false);
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), 300);
        return () => clearTimeout(timer);
    }, []);

    return (
        <>
            <Stack.Screen options={{ title: words.title }} />
            <FlatList
                data={team ? people : []}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                style={{ backgroundColor: colors.grouped }}
                contentContainerStyle={{ paddingBottom: spacing.lg }}
                ListHeaderComponent={
                    team ? (
                        <>
                            {state === "failed" ? (
                                <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                                    <Pill grouped icon="wifi.slash" text={t.project.old} />
                                </View>
                            ) : null}
                            <ProfileHead
                                picture={
                                    <Avatar
                                        name={team.name}
                                        kind="group"
                                        size={HEAD_PICTURE}
                                        path={team.picture}
                                    />
                                }
                                name={team.name}
                                line={team.guest ? words.guest : null}
                            />
                            <Heading text={t.project.members} count={people.length} />
                        </>
                    ) : undefined
                }
                ListEmptyComponent={
                    team ? undefined : state === "failed" ? (
                        <EmptyPlace>
                            <Message
                                icon="exclamationmark.circle"
                                title={words.failed.title}
                                body={words.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        </EmptyPlace>
                    ) : waited ? (
                        <ActivityIndicator
                            accessibilityLabel={t.loading}
                            style={{ marginTop: spacing.lg }}
                        />
                    ) : undefined
                }
                ListFooterComponent={
                    team?.created ? (
                        <View style={{ marginTop: spacing.md }}>
                            <DetailRow
                                place={placeOf(0, 1)}
                                name={t.project.created}
                                // It may be years back, so with its year.
                                value={new Intl.DateTimeFormat(language, {
                                    dateStyle: "medium",
                                }).format(team.created)}
                            />
                        </View>
                    ) : undefined
                }
                renderItem={({ item, index }) => (
                    <PersonRow
                        place={placeOf(index, people.length)}
                        name={
                            item.userId === me
                                ? format(t.chats.row.self, { name: item.name })
                                : item.name
                        }
                        detail={item.title}
                        role={item.userId === team?.ownerId ? t.project.roles.owner : null}
                        userId={item.userId}
                        picture={item.picture}
                        onPress={() => openPerson(item.userId, item.name)}
                    />
                )}
            />
        </>
    );
}
