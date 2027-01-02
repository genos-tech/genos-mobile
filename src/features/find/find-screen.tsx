/** One search over chats, tasks, notes, to-dos and people, opened from every tab. */
import { Stack, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Chips } from "@/components/chips";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useChatRow } from "@/features/chats/use-chat-row";
import { useChats } from "@/features/chats/use-chats";
import { HitRow } from "@/features/search/hit-row";
import { SearchBar } from "@/features/search/search-bar";
import {
    OlderMessages,
    SearchNotice,
    searchNotice,
    useOutcome,
} from "@/features/search/search-results";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { markScreenOpened } from "@/platform/simulator-check";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import { type Scope, SCOPES } from "@shared/find";
import { format } from "@shared/format";

import { beforeTyping, type Row, whileTyping } from "./find-rows";
import { FoundRow } from "./found-row";
import { PeopleFound } from "./people-found";
import { useFind } from "./use-find";

const NO_CHATS: Chat[] = [];
/** As high as a row with two lines, so that nothing moves when the task is there. */
const PLACE = 66;

const keyOf = (row: Row) => row.key;

export function FindScreen({ start }: { start: Scope }) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const { list } = useChats();
    const { renderChat } = useChatRow(list);
    const chats = list?.chats ?? NO_CHATS;
    const [scope, setScope] = useState(start);
    /** The question for which every chat with such a name was asked to be shown. */
    const [allChatsFor, setAllChatsFor] = useState("");
    const { query, messages, server, again, device, ready, recent, favorites, offline } =
        useFind(scope);

    const router = useRouter();
    const navigation = useNavigation();
    const whenShown = useCallback(
        // The names of the stack's events are not in the type of this hook.
        (shown: () => void) => navigation.addListener("transitionEnd" as never, shown),
        [navigation]
    );

    useEffect(() => {
        if (ready) markScreenOpened("find");
    }, [ready]);

    // What is typed is asked a moment later, and the screen is drawn before that.
    const inChats = scope === "all" || scope === "chats";
    const asked = inChats && messages.state.query === query ? messages.state : null;
    const messagesAsked = inChats && (!asked || !asked.read || asked.server === "asking");
    const settled =
        ready && !messagesAsked && server.server !== "asking" && server.named !== "asking";

    const byId = useMemo(() => new Map(chats.map((chat) => [chat.id, chat])), [chats]);
    const nameOf = (chat: Chat) => chatName(chat, userId, t.chats.row);
    const rows = query
        ? whileTyping({
              scope,
              query,
              server,
              // Those of the words before stay until there is something to put in their place.
              hits: inChats ? messages.state.hits : [],
              messagesAsked,
              device,
              chats,
              chatWords: t.chats.row,
              userId,
              allChats: allChatsFor === query,
          })
        : beforeTyping(scope, recent, favorites, device, { chats, nameOf });

    const count = rows.filter((row) => "chat" in row || "hit" in row || "found" in row).length;
    const none = asked?.broken
        ? t.search.broken
        : scope === "all"
          ? format(t.search.none, { query })
          : format(t.find.noneIn, { query, scope: t.find.scopes[scope] });
    useOutcome(
        // People say themselves what was found of them.
        settled && query !== "" && scope !== "people",
        asked?.older === "loading",
        count ? format(t.search.found, { count }) : none
    );

    const states = [asked?.server, server.server];
    const onlyHere = offline || states.includes("offline");
    const worst = states.includes("failed")
        ? "failed"
        : states.includes("short")
          ? "short"
          : states.includes("partly")
            ? "partly"
            : "done";
    const found = query
        ? searchNotice(t, { broken: !!asked?.broken, offline: onlyHere, server: worst })
        : null;
    // The words for messages alone are those of the search in a chat.
    const notice =
        found && !onlyHere && !asked?.broken && scope !== "chats"
            ? worst === "short"
                ? { ...found, text: t.find.short }
                : worst === "partly"
                  ? { ...found, text: t.find.partly }
                  : found
            : found;
    const retry = asked?.broken || (!onlyHere && (worst === "failed" || worst === "short"));

    const renderItem = ({ item }: { item: Row }) => {
        if ("heading" in item) {
            return <Heading text={t.find.headings[item.heading]} count={0} />;
        }
        if ("chat" in item) return renderChat(item.chat);
        if ("hit" in item) {
            return (
                <HitRow
                    hit={item.hit}
                    chat={byId.get(item.hit.channelId) ?? null}
                    inChat={false}
                    userId={userId}
                    times={times}
                    now={today}
                />
            );
        }
        if ("found" in item) {
            return <FoundRow found={item.found} chat={item.inChat} today={today} times={times} />;
        }
        if ("showAll" in item) {
            return (
                <Button
                    variant="link"
                    title={
                        item.count
                            ? format(t.find.showAll, { count: item.count })
                            : t.find.allMessages
                    }
                    onPress={() => {
                        // Every chat of that name, and not the few of the chats' own view.
                        if (item.showAll === "chats" && item.count) setAllChatsFor(query);
                        setScope(item.showAll);
                    }}
                    style={{ alignSelf: "flex-start", marginStart: spacing.sm }}
                />
            );
        }
        return (
            <View
                accessible
                accessibilityLiveRegion="polite"
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    minHeight: PLACE,
                    paddingHorizontal: spacing.md,
                }}
            >
                {item.state === "asking" ? <ActivityIndicator /> : null}
                <ThemedText variant="secondary" style={{ flex: 1 }}>
                    {format(t.find.named[item.state], { id: item.looking })}
                </ThemedText>
            </View>
        );
    };

    const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
    const insets = useSafeAreaInsets();
    const bottom = Math.max(keyboard, insets.bottom);

    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            {/* Its name, until the field stands in the bar's place. */}
            <Stack.Screen options={{ title: t.find.title }} />
            {/* One bar: the field, and one way out of the search. */}
            <SearchBar
                placeholder={t.find.field}
                test="search"
                onType={messages.setTyped}
                whenShown={whenShown}
                leave={() => router.back()}
            />
            <View style={{ paddingVertical: spacing.xs }}>
                <Chips
                    value={scope}
                    onChange={setScope}
                    options={SCOPES.map((value) => ({ value, label: t.find.scopes[value] }))}
                />
            </View>
            {scope === "people" ? (
                <PeopleFound query={query} everywhere={() => setScope("all")} />
            ) : (
                <FlatList
                    testID="find-results"
                    data={rows}
                    keyExtractor={keyOf}
                    renderItem={renderItem}
                    contentInsetAdjustmentBehavior="never"
                    automaticallyAdjustsScrollIndicatorInsets={false}
                    contentInset={{ bottom }}
                    scrollIndicatorInsets={{ bottom }}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    ListHeaderComponent={
                        <SearchNotice notice={notice} onAgain={retry ? again : null} />
                    }
                    ListEmptyComponent={
                        <EmptyPlace>
                            {query ? (
                                !settled ? (
                                    <ListSkeleton />
                                ) : asked?.broken ? undefined : (
                                    <Message icon="magnifyingglass" title={none}>
                                        {scope === "all" ? null : (
                                            <Button
                                                title={t.find.everywhere}
                                                onPress={() => setScope("all")}
                                            />
                                        )}
                                    </Message>
                                )
                            ) : !ready ? (
                                <ListSkeleton />
                            ) : (
                                <Message icon="magnifyingglass" title={t.find.empty} />
                            )}
                        </EmptyPlace>
                    }
                    ListFooterComponent={
                        <View
                            style={{ alignItems: "center", gap: spacing.sm, padding: spacing.md }}
                        >
                            {query && rows.length && !settled ? (
                                <ActivityIndicator accessibilityLabel={t.loading} />
                            ) : null}
                            {scope === "chats" && query && settled ? (
                                <OlderMessages search={messages} times={times} now={today} />
                            ) : null}
                        </View>
                    }
                />
            )}
        </View>
    );
}
