import { Stack, useRouter } from "expo-router";
import { LineSymbol } from "@/components/line-symbol";
import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Pressable,
    StyleSheet,
    Switch,
    View,
} from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { retryData, useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { partnerId } from "@shared/chat-row";
import { type Colleague, findColleagues } from "@shared/start-chat";

import { ListSkeleton } from "./list-skeleton";
import { useOnline } from "./use-chats";

const AVATAR = 40;
const NOBODY: Colleague[] = [];
const keyOf = (person: Colleague) => person.userId;

/** The people of the team, or null when they could not be read; undefined while on their way. */
function useColleagues() {
    const state = useDataState();
    const starter = state.status === "ready" ? state.data.starter : null;
    const [attempt, setAttempt] = useState(0);
    const [answer, setAnswer] = useState<{ attempt: number; people: Colleague[] | null }>();
    useEffect(() => {
        if (!starter) return;
        let gone = false;
        const got = (people: Colleague[] | null) => {
            if (!gone) setAnswer({ attempt, people });
        };
        starter.people().then(got, () => got(null));
        return () => {
            gone = true;
        };
    }, [starter, attempt]);

    const failed = state.status === "failed" || (state.status === "ready" && !starter);
    return {
        people: failed ? null : answer?.attempt === attempt ? answer.people : undefined,
        retry() {
            if (state.status === "failed") retryData();
            else setAttempt((n) => n + 1);
        },
    };
}

export function NewChatScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const words = t.newChat;
    const router = useRouter();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const { people, retry } = useColleagues();
    const online = useOnline();

    const [group, setGroup] = useState(false);
    const [query, setQuery] = useState("");
    const [name, setName] = useState("");
    const [hidden, setHidden] = useState(false);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    /** What is being made: a person's id, or "group". */
    const [busy, setBusy] = useState<string | null>(null);
    const making = useRef(false);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    const loaded = !!people;
    useEffect(() => {
        if (loaded) onReady?.();
    }, [loaded, onReady]);
    useTestPress("new-group", loaded ? () => setGroup(true) : null);

    const open = (chatId: string) => {
        router.dismiss();
        router.push(`/chat/${chatId}`);
    };

    const reason = (error: unknown) => {
        const failure = error instanceof ApiError ? error : null;
        const said = words.failed;
        if (failure?.limitReached) return said.limit;
        if (failure?.kind === "offline" && failure.unsent) return said.offline;
        if (failure && ["rejected", "forbidden", "not-found"].includes(failure.kind)) {
            return said.refused;
        }
        // A direct chat is made only once, however often it is asked for. A group is not.
        return group ? said.unsure : said.server;
    };

    async function make(what: string, ask: () => Promise<string>) {
        if (!data || making.current) return;
        making.current = true;
        setBusy(what);
        try {
            const chatId = await ask();
            const where = await data.chats.started(chatId);
            // Not over another screen, when this one was closed meanwhile.
            if (!here.current) return;
            // Two people have one direct chat, also when they share more than one team.
            if (where === "elsewhere") Alert.alert(words.failed.title, words.failed.elsewhere);
            else open(chatId);
        } catch (error) {
            // It may have been made all the same.
            void data.chats.refresh();
            if (here.current) Alert.alert(words.failed.title, reason(error));
        } finally {
            making.current = false;
            if (here.current) setBusy(null);
        }
    }

    function write(person: Colleague) {
        const starter = data?.starter;
        if (!starter || making.current) return;
        const there = data.chats.get().chats.find((chat) => partnerId(chat) === person.userId);
        if (there) {
            // The sheet is on its way out: no second tap opens the chat again.
            making.current = true;
            open(there.id);
        } else void make(person.userId, () => starter.direct(person.userId));
    }

    const choose = (userId: string) =>
        setPicked((before) => {
            const after = new Set(before);
            if (!after.delete(userId)) after.add(userId);
            return after;
        });

    function create() {
        const starter = data?.starter;
        if (starter) void make("group", () => starter.group(name, hidden, [...picked]));
    }

    // A group takes people of this team only.
    const all = people ?? NOBODY;
    const offered = group ? all.filter((person) => !person.external) : all;
    const shown = findColleagues(offered, query);
    const searching = query.trim() !== "";
    const chosen = picked.size > 0 || name.trim() !== "";

    return (
        <>
            <Stack.Screen
                options={{
                    title: group ? words.group : words.title,
                    // Pulling the sheet down would lose what was chosen for a group.
                    gestureEnabled: !chosen,
                }}
            />
            <Stack.SearchBar
                placeholder={words.search}
                placement="stacked"
                hideWhenScrolling={false}
                autoCapitalize="none"
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                onCancelButtonPress={() => setQuery("")}
            />
            <Stack.Toolbar placement="left">
                {group ? (
                    <Stack.Toolbar.Button
                        icon="chevron.backward"
                        accessibilityLabel={t.back}
                        onPress={() => setGroup(false)}
                    />
                ) : (
                    <Stack.Toolbar.Button
                        icon="xmark"
                        accessibilityLabel={words.close}
                        onPress={() => router.back()}
                    />
                )}
            </Stack.Toolbar>
            {group ? (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button
                        variant="done"
                        tintColor={colors.accent}
                        disabled={!name.trim() || !loaded || busy !== null}
                        onPress={create}
                    >
                        {busy === "group" ? words.creating : words.create}
                    </Stack.Toolbar.Button>
                </Stack.Toolbar>
            ) : null}
            <FlatList
                data={shown}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ backgroundColor: colors.background }}
                ListHeaderComponent={
                    searching || !people ? undefined : group ? (
                        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}>
                            <TextField
                                label={words.groupName}
                                value={name}
                                onChangeText={setName}
                                maxLength={100}
                                returnKeyType="done"
                            />
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: spacing.sm,
                                    minHeight: MIN_TOUCH,
                                    paddingVertical: spacing.sm,
                                }}
                            >
                                {/* VoiceOver reads it as the switch's name. */}
                                <ThemedText accessible={false} style={{ flexShrink: 1 }}>
                                    {words.private}
                                </ThemedText>
                                <Switch
                                    accessibilityRole="switch"
                                    accessibilityLabel={words.private}
                                    value={hidden}
                                    onValueChange={setHidden}
                                    trackColor={{ true: colors.accent }}
                                />
                            </View>
                            <View
                                style={{
                                    flexDirection: "row",
                                    justifyContent: "space-between",
                                    paddingTop: spacing.sm,
                                }}
                            >
                                <ThemedText variant="secondary" accessibilityRole="header">
                                    {words.members}
                                </ThemedText>
                                {/* Also the chosen ones a search hides. */}
                                <ThemedText variant="secondary">
                                    {picked.size ? String(picked.size) : ""}
                                </ThemedText>
                            </View>
                        </View>
                    ) : (
                        <Row
                            spoken={words.group}
                            picture={<GroupPicture />}
                            title={words.group}
                            onPress={() => setGroup(true)}
                            end={
                                <LineSymbol
                                    name="chevron.forward"
                                    tintColor={colors.textTertiary}
                                    size={14}
                                />
                            }
                        />
                    )
                }
                renderItem={({ item }) => {
                    const there = online.has(item.userId);
                    const checked = picked.has(item.userId);
                    return (
                        <Row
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
                            checked={group ? checked : undefined}
                            busy={busy === item.userId}
                            disabled={busy !== null}
                            onPress={() => (group ? choose(item.userId) : write(item))}
                            end={
                                group ? (
                                    <LineSymbol
                                        name={checked ? "checkmark.circle.fill" : "circle"}
                                        tintColor={
                                            checked ? colors.accentText : colors.textTertiary
                                        }
                                        size={24}
                                    />
                                ) : null
                            }
                        />
                    );
                }}
                ListEmptyComponent={
                    <EmptyPlace>
                        {people === undefined ? (
                            <ListSkeleton />
                        ) : people === null ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={words.loadFailed.title}
                                body={words.loadFailed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <Message title={searching ? words.noPeople : words.alone} />
                        )}
                    </EmptyPlace>
                }
            />
        </>
    );
}

function GroupPicture() {
    return <Avatar name="" kind="group" size={AVATAR} />;
}

/** One person, or the way to a group. With `checked`, a box to tick. */
function Row({
    spoken,
    picture,
    title,
    detail,
    end,
    checked,
    busy,
    disabled,
    onPress,
}: {
    spoken: string;
    picture: React.ReactNode;
    title: string;
    detail?: string;
    end: React.ReactNode;
    checked?: boolean;
    busy?: boolean;
    disabled?: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole={checked === undefined ? "button" : "checkbox"}
            accessibilityLabel={spoken}
            accessibilityState={{ checked, busy: !!busy, disabled: !!disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingStart: spacing.md,
                backgroundColor: pressed ? colors.fill : colors.background,
            })}
        >
            {picture}
            <View
                style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    minHeight: 56,
                    paddingVertical: spacing.sm,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <View style={{ flex: 1 }}>
                    {/* A name written right to left stays beside its picture. */}
                    <ThemedText style={{ alignSelf: "flex-start" }}>{title}</ThemedText>
                    {detail ? (
                        <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                            {detail}
                        </ThemedText>
                    ) : null}
                </View>
                {busy ? <ActivityIndicator /> : end}
            </View>
        </Pressable>
    );
}
