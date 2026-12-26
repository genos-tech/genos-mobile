import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { EmptyPlace, Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing, useLargeText } from "@/theme";
import { findGroups, type FoundGroup } from "@shared/find-groups";
import { format } from "@shared/format";

import { ChoiceRow } from "./colleagues";
import { ListSkeleton } from "./list-skeleton";
import { useIsOffline } from "./use-chats";
import { useFoundGroups, useJoining } from "./use-groups";

const NONE: FoundGroup[] = [];
const keyOf = (group: FoundGroup) => group.id;

/** The groups of the team one is not in. An open one is joined with a tap, and its chat opens. */
export function FindGroupsScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const words = t.findGroups;
    const router = useRouter();
    const offline = useIsOffline();
    const { groups, retry } = useFoundGroups();
    const [query, setQuery] = useState("");
    const { busy, isAsked, enter } = useJoining((id) => {
        // Also what this was opened from.
        router.dismissAll();
        router.push(`/chat/${id}`);
    });
    const shown = useMemo(() => findGroups(groups ?? NONE, query), [groups, query]);

    const loaded = !!groups;
    useEffect(() => {
        if (loaded) onReady?.();
    }, [loaded, onReady]);

    return (
        <>
            <Stack.SearchBar
                placeholder={words.search}
                placement="stacked"
                hideWhenScrolling={false}
                autoCapitalize="none"
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                onCancelButtonPress={() => setQuery("")}
            />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.newChat.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <FlatList
                data={shown}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ backgroundColor: colors.background }}
                renderItem={({ item }) => {
                    const asked = item.isPrivate && isAsked(item.id);
                    const does = !item.isPrivate ? words.join : asked ? words.asked : words.ask;
                    const about = item.isPrivate
                        ? words.private
                        : item.description ||
                          (item.members === null
                              ? ""
                              : format(words.members, { count: item.members }));
                    return (
                        <ChoiceRow
                            spoken={[item.name, about, does].filter(Boolean).join(". ")}
                            picture={<Avatar name="" kind="group" size={40} path={item.picture} />}
                            title={item.name}
                            detail={about}
                            endBelow
                            busy={busy === item.id}
                            disabled={busy !== null || asked}
                            onPress={() => enter(item)}
                            end={<What does={does} isPrivate={item.isPrivate} asked={asked} />}
                        />
                    );
                }}
                ListEmptyComponent={
                    <EmptyPlace>
                        {groups === undefined ? (
                            <ListSkeleton />
                        ) : groups === null ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={words.loadFailed}
                                body={
                                    offline ? t.newChat.failed.offline : t.newChat.loadFailed.body
                                }
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <Message title={query.trim() ? words.noMatch : words.none} />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}

/** What a tap does, at the end of a row; the row is the button. */
function What({ does, isPrivate, asked }: { does: string; isPrivate: boolean; asked: boolean }) {
    const large = useLargeText();
    const color = asked ? colors.textSecondary : colors.accentText;
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.xs,
                maxWidth: large ? undefined : "45%",
            }}
        >
            {isPrivate ? (
                <LineSymbol name={asked ? "checkmark" : "lock.fill"} tintColor={color} size={13} />
            ) : null}
            <ThemedText variant="secondary" style={{ color, fontWeight: "600", flexShrink: 1 }}>
                {does}
            </ThemedText>
        </View>
    );
}
