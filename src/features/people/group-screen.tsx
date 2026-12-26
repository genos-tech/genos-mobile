/** The people that a group such as "@design" stands for. It is changed on the web. */
import { Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { HEAD_PICTURE, PersonRow, ProfileHead } from "@/components/profile";
import { placeOf } from "@/components/rows";
import { useMessages } from "@/i18n";
import { colors, radius, spacing } from "@/theme";
import type { TeamPerson } from "@shared/profile-pictures";

import { openPerson } from "./open-person";
import { useGroupPeople, useTeamPeople } from "./use-people";

const keyOf = (person: TeamPerson) => person.userId;

export function GroupScreen({
    id,
    name,
    onReady,
}: {
    id: string;
    name: string;
    onReady?: () => void;
}) {
    const t = useMessages();
    const words = t.mentionGroup;
    const { ids, state, retry } = useGroupPeople(id);
    const everyone = useTeamPeople();
    const gone = state === "gone";
    const people = gone
        ? []
        : (ids ?? [])
              .flatMap((one) => everyone.get(one) ?? [])
              .sort((a, b) => a.name.localeCompare(b.name));
    const settled = gone || !!ids;
    useEffect(() => {
        if (settled) onReady?.();
    }, [settled, onReady]);

    return (
        <FlatList
            data={people}
            keyExtractor={keyOf}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ paddingBottom: spacing.lg }}
            ListHeaderComponent={
                <>
                    <Stack.Screen options={{ title: words.title }} />
                    {ids && state === "failed" ? (
                        <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
                            <Pill grouped icon="wifi.slash" text={t.project.old} />
                        </View>
                    ) : null}
                    <ProfileHead
                        picture={
                            <View
                                style={{
                                    width: HEAD_PICTURE,
                                    height: HEAD_PICTURE,
                                    borderRadius: radius.full,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    backgroundColor: colors.accentSubtle,
                                }}
                            >
                                <SymbolView
                                    name="at"
                                    size={Math.round(HEAD_PICTURE * 0.46)}
                                    tintColor={colors.accentText}
                                />
                            </View>
                        }
                        name={name ? `@${name}` : words.title}
                    />
                    {ids && !gone ? (
                        <Heading text={t.project.members} count={people.length} />
                    ) : null}
                </>
            }
            ListEmptyComponent={
                gone ? (
                    <EmptyPlace>
                        <Message
                            icon="person.2.slash"
                            title={words.gone.title}
                            body={words.gone.body}
                        />
                    </EmptyPlace>
                ) : ids ? undefined : state === "failed" ? (
                    <EmptyPlace>
                        <Message
                            icon="exclamationmark.circle"
                            title={words.failed.title}
                            body={words.failed.body}
                        >
                            <Button title={t.error.retry} onPress={retry} />
                        </Message>
                    </EmptyPlace>
                ) : (
                    <ActivityIndicator
                        accessibilityLabel={t.loading}
                        style={{ marginTop: spacing.lg }}
                    />
                )
            }
            renderItem={({ item, index }) => (
                <PersonRow
                    place={placeOf(index, people.length)}
                    name={item.name}
                    detail={item.title}
                    userId={item.userId}
                    picture={item.picture}
                    onPress={() => openPerson(item.userId, item.name)}
                />
            )}
        />
    );
}
