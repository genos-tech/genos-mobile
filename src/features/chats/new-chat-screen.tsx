import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { confirmButton } from "@/components/confirm-button";
import { Heading } from "@/components/heading";
import { LineSymbol } from "@/components/line-symbol";
import { EmptyPlace, Message } from "@/components/message-view";
import { SearchField } from "@/components/search-field";
import { TextField } from "@/components/text-field";
import { useDataState } from "@/features/data/data";
import { PrivacyCard } from "@/features/people/privacy-card";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { partnerId } from "@shared/chat-row";
import { format } from "@shared/format";
import { type Colleague, findColleagues } from "@shared/start-chat";

import { ChoiceRow, Tick, useColleagues } from "./colleagues";
import { ListSkeleton } from "./list-skeleton";
import { useOnline } from "./use-chats";

const AVATAR = 40;
const NOBODY: Colleague[] = [];
const keyOf = (person: Colleague) => person.userId;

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
    const [isPrivate, setIsPrivate] = useState(false);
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

    /** Each of the two has a search field of its own: nothing hidden goes on narrowing the other. */
    const showGroup = (on: boolean) => {
        setQuery("");
        setGroup(on);
    };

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
        if (starter) void make("group", () => starter.group(name, isPrivate, [...picked]));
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
            {/* For a group the field stands under its name, right above the people. */}
            {group ? null : (
                <Stack.SearchBar
                    placeholder={words.search}
                    placement="stacked"
                    hideWhenScrolling={false}
                    autoCapitalize="none"
                    onChangeText={(event) => setQuery(event.nativeEvent.text)}
                    onCancelButtonPress={() => setQuery("")}
                />
            )}
            <Stack.Toolbar placement="left">
                {group ? (
                    <Stack.Toolbar.Button
                        icon="chevron.backward"
                        accessibilityLabel={t.back}
                        onPress={() => showGroup(false)}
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
                        {...confirmButton(!name.trim() || !loaded || busy !== null)}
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
                    !people ? undefined : group ? (
                        <View>
                            <View
                                style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}
                            >
                                <TextField
                                    label={words.groupName}
                                    value={name}
                                    onChangeText={setName}
                                    maxLength={100}
                                    returnKeyType="done"
                                />
                            </View>
                            {/* Also the chosen ones a search hides. */}
                            <Heading
                                text={words.members}
                                count={
                                    picked.size ? format(words.chosen, { count: picked.size }) : 0
                                }
                            />
                            <View
                                style={{
                                    paddingHorizontal: spacing.md,
                                    paddingBottom: spacing.sm,
                                }}
                            >
                                <SearchField
                                    value={query}
                                    onChange={setQuery}
                                    placeholder={words.search}
                                    clear={t.emoji.clear}
                                />
                            </View>
                        </View>
                    ) : searching ? undefined : (
                        <>
                            <ChoiceRow
                                spoken={words.group}
                                picture={<GroupPicture />}
                                title={words.group}
                                onPress={() => showGroup(true)}
                                end={<Onward />}
                            />
                            {data?.groupFinder ? (
                                <ChoiceRow
                                    spoken={t.findGroups.open}
                                    picture={<SearchPicture />}
                                    title={t.findGroups.open}
                                    onPress={() => router.push("/find-groups")}
                                    end={<Onward />}
                                />
                            ) : null}
                        </>
                    )
                }
                ListFooterComponent={
                    group && people ? (
                        <View style={{ padding: spacing.md }}>
                            <PrivacyCard
                                atMostAsked
                                isPrivate={isPrivate}
                                isHidden={false}
                                busy={busy !== null}
                                onChange={(next) => setIsPrivate(next.isPrivate)}
                            />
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
                            checked={group ? checked : undefined}
                            busy={busy === item.userId}
                            disabled={busy !== null}
                            onPress={() => (group ? choose(item.userId) : write(item))}
                            end={group ? <Tick checked={checked} /> : null}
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

function SearchPicture() {
    return (
        <View
            style={{
                width: AVATAR,
                height: AVATAR,
                borderRadius: AVATAR / 2,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.fill,
            }}
        >
            <LineSymbol name="magnifyingglass" tintColor={colors.textSecondary} size={18} />
        </View>
    );
}

function Onward() {
    return <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={14} />;
}
