/** Choosing who else comes into a group, or into a chat of several people. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { ChoiceRow, Tick, useColleagues } from "@/features/chats/colleagues";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useIsOffline, useOnline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing, useLargeText } from "@/theme";
import { MOST_PEOPLE, roomFor } from "@shared/chat-members";
import { profileName } from "@shared/chat-profile";
import { format } from "@shared/format";
import { type Colleague, findColleagues } from "@shared/start-chat";

import { useChatProfile } from "./use-chat-profile";

const AVATAR = 40;
const NOBODY: Colleague[] = [];
const keyOf = (person: Colleague) => person.userId;

export function AddPeopleScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const words = t.chatPage.add;
    const router = useRouter();
    const large = useLargeText();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const state = useDataState();
    const chatMembers = state.status === "ready" ? state.data.chatMembers : null;
    const online = useOnline();
    const offline = useIsOffline();
    const { answer, failed, retry } = useChatProfile(id);
    const profile = answer === "gone" ? null : answer;
    const { people, retry: retryPeople } = useColleagues();
    const [query, setQuery] = useState("");
    const [picked, setPicked] = useState<ReadonlyMap<string, Colleague>>(new Map());
    const [busy, setBusy] = useState(false);
    const adding = useRef(false);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => void (here.current = false);
    }, []);

    const members = profile?.members;
    /** Of this team, and not in it yet. */
    const offered = useMemo(() => {
        if (!members) return people === null || people === undefined ? people : undefined;
        const inside = new Set(members.map((one) => one.userId));
        return people?.filter((one) => !one.external && !inside.has(one.userId)) ?? people;
    }, [people, members]);
    // Someone else can have added one of them meanwhile.
    const chosen = [...picked.values()].filter((one) =>
        offered?.some((other) => other.userId === one.userId)
    );
    const room = profile && roomFor(profile);
    const full = typeof room === "number" && chosen.length >= room;
    const ready = !!offered;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const choose = (person: Colleague) => {
        haptics.selection();
        setPicked((before) => {
            const after = new Map(before);
            if (!after.delete(person.userId)) after.set(person.userId, person);
            return after;
        });
    };
    useTestPress(
        "add-people-pick",
        offered ? () => offered.slice(0, room ?? 2).forEach(choose) : null
    );

    async function add() {
        if (!profile || !chatMembers || adding.current || !chosen.length) return;
        if (offline) return Alert.alert(words.failed.title, words.failed.offline);
        adding.current = true;
        setBusy(true);
        const chat = { id, kind: profile.kind, name: profileName(profile, me, t.chats.row) };
        const outcome = await chatMembers.add(chat, chosen).catch(() => "refused" as const);
        adding.current = false;
        if (!here.current) return;
        setBusy(false);
        // The chat's page below shows them.
        if (outcome === "done") return router.back();
        const { title, refused, unsureTitle, unsure } = words.failed;
        if (outcome === "unsure") return Alert.alert(unsureTitle, unsure);
        Alert.alert(
            title,
            outcome === "full" ? format(words.full, { max: MOST_PEOPLE }) : refused
        );
    }

    const shown = findColleagues(offered ?? NOBODY, query);
    const searching = query.trim() !== "";
    const unread = offered === null || (failed && !members) || answer === "gone";
    return (
        <>
            {/* Pulling the sheet down would lose who was chosen. */}
            <Stack.Screen options={{ title: words.title, gestureEnabled: !chosen.length }} />
            <Stack.SearchBar
                placeholder={t.newChat.search}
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
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    variant="done"
                    tintColor={colors.accent}
                    disabled={!chosen.length || busy}
                    onPress={() => void add()}
                >
                    {busy ? words.doing : words.done}
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <FlatList
                data={shown}
                extraData={picked}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ backgroundColor: colors.background }}
                ListHeaderComponent={
                    ready && offered.length ? (
                        <View
                            style={{
                                flexDirection: large ? "column" : "row",
                                justifyContent: "space-between",
                                gap: spacing.sm,
                                paddingHorizontal: spacing.md,
                                paddingVertical: spacing.sm,
                            }}
                        >
                            <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                                {words.history}
                            </ThemedText>
                            {/* Also the chosen ones a search hides. */}
                            <ThemedText
                                variant="footnote"
                                accessibilityLiveRegion="polite"
                                style={{
                                    flexShrink: 0,
                                    color: full ? colors.text : colors.textSecondary,
                                    fontVariant: ["tabular-nums"],
                                }}
                            >
                                {room === null
                                    ? chosen.length
                                        ? String(chosen.length)
                                        : ""
                                    : format(words.count, {
                                          count: (members?.length ?? 0) + chosen.length,
                                          max: MOST_PEOPLE,
                                      })}
                            </ThemedText>
                        </View>
                    ) : undefined
                }
                renderItem={({ item }) => {
                    const there = online.has(item.userId);
                    const checked = picked.has(item.userId);
                    return (
                        <ChoiceRow
                            spoken={[item.name, item.detail, there && t.chats.row.online]
                                .filter(Boolean)
                                .join(". ")}
                            picture={
                                <Avatar
                                    name={item.name}
                                    size={AVATAR}
                                    online={there}
                                    userId={item.userId}
                                />
                            }
                            title={item.name}
                            detail={item.detail}
                            checked={checked}
                            faint={full && !checked}
                            disabled={busy || (full && !checked)}
                            onPress={() => choose(item)}
                            end={<Tick checked={checked} />}
                        />
                    );
                }}
                ListEmptyComponent={
                    <EmptyPlace>
                        {unread ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.newChat.loadFailed.title}
                                body={t.newChat.loadFailed.body}
                            >
                                <Button
                                    title={t.error.retry}
                                    onPress={() => {
                                        if (offered === null) retryPeople();
                                        else retry();
                                    }}
                                />
                            </Message>
                        ) : !ready ? (
                            <ListSkeleton />
                        ) : (
                            <Message title={searching ? t.newChat.noPeople : words.nobody} />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}
