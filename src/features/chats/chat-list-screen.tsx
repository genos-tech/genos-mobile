import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, Settings, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { MovingList } from "@/components/moving-list";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { FlaggedLink } from "@/features/flags/flagged-link";
import { openPeek } from "@/features/peek/peek";
import { SearchBar } from "@/features/search/search-bar";
import { SearchResults } from "@/features/search/search-results";
import { useSearch } from "@/features/search/use-search";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { type ChatFilter, FILTERS, partnerId } from "@shared/chat-row";
import { type Chat, isUnread } from "@shared/chats";
import { format } from "@shared/format";

import { ChatListRow } from "./chat-row";
import { FilterChips } from "./filter-chips";
import { ListSkeleton } from "./list-skeleton";
import { useChatAct } from "./use-chat-swipe";
import { useChats, useOnline } from "./use-chats";

const NO_CHATS: Chat[] = [];
const keyOf = (chat: Chat) => chat.id;

export function ChatListScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const { list, failed, refresh, retry } = useChats();
    const [filter, setFilter] = useState<ChatFilter>("all");
    const [pulled, setPulled] = useState(false);

    const open = useCallback((id: string) => router.push(`/chat/${id}`), [router]);
    const peek = useCallback(
        (id: string) => openPeek(router, { peek: { kind: "chat", id }, open: () => open(id) }),
        [router, open]
    );
    const act = useChatAct();
    /** The one whose actions the simulator job takes a picture of. */
    const swiped = TEST_PRESSES
        ? list?.chats.find((chat) => chat.latestMessage && !isUnread(chat))?.id
        : undefined;
    const drafts = list?.drafts;
    const pinned = list?.pinned;
    const muted = list?.muted;
    const online = useOnline();
    const renderChat = useCallback(
        (item: Chat) => {
            const partner = partnerId(item);
            return (
                <ChatListRow
                    chat={item}
                    draft={drafts?.[item.id]}
                    userId={userId}
                    times={times}
                    now={now}
                    pinned={pinned?.has(item.id)}
                    muted={muted?.has(item.id)}
                    online={partner !== null && online.has(partner)}
                    onOpen={open}
                    onPeek={peek}
                    onAct={act}
                    testPress={item.id === swiped ? "chat-swipe" : undefined}
                />
            );
        },
        [drafts, pinned, muted, online, userId, times, now, open, peek, act, swiped]
    );

    const renderItem = useCallback(({ item }: { item: Chat }) => renderChat(item), [renderChat]);
    const listRef = useRef<{ scrollToOffset: (to: { offset: number }) => void }>(null);
    const search = useSearch();
    const searching = search.typed !== "";

    const ready = list?.status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    const chats = list?.chats ?? NO_CHATS;
    useTestPress(
        "chats-scrolled",
        chats.length ? () => listRef.current?.scrollToOffset({ offset: 80 }) : null
    );
    const unreadChat = chats.find(({ unreadCount }) => unreadCount > 0) ?? chats[0];
    useTestPress("chat-peek", unreadChat ? () => peek(unreadChat.id) : null);
    const some = filter === "all" ? chats : chats.filter(FILTERS[filter]);
    const shown = Settings.get("probeMarked") ? some.filter((chat) => chat.markedUnread) : some;
    const offline = ready && list.offline && list.asOf !== null ? list.asOf : null;

    const pull = async () => {
        setPulled(true);
        await refresh();
        setPulled(false);
    };

    return (
        <>
            <SearchBar placeholder={t.search.everywhere} test="search" onType={search.setTyped} />
            <MovingList
                {...({ ref: listRef } as object)}
                // Covered by what was found.
                accessibilityElementsHidden={searching}
                importantForAccessibility={searching ? "no-hide-descendants" : "auto"}
                data={shown}
                keyExtractor={keyOf}
                renderItem={renderItem}
                contentInsetAdjustmentBehavior="automatic"
                style={[{ backgroundColor: colors.background }, unmirrored]}
                contentContainerStyle={rightToLeftContent}
                refreshControl={
                    <RefreshControl refreshing={pulled} onRefresh={() => void pull()} />
                }
                ListHeaderComponent={
                    ready && chats.length ? (
                        <View style={{ gap: spacing.xs, paddingBottom: spacing.xs }}>
                            <FilterChips value={filter} onChange={setFilter} />
                            {offline === null ? null : (
                                <View
                                    style={{ flexDirection: "row", paddingHorizontal: spacing.md }}
                                >
                                    <Pill
                                        icon="wifi.slash"
                                        text={format(t.chats.offline, {
                                            time: times.moment(offline, now),
                                        })}
                                    />
                                </View>
                            )}
                            {filter === "all" ? <FlaggedLink /> : null}
                        </View>
                    ) : undefined
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {ready ? (
                            chats.length ? (
                                <Message title={t.chats.noneInFilter} />
                            ) : (
                                <Message
                                    icon="bubble.left.and.bubble.right"
                                    title={t.chats.empty}
                                    body={t.chats.emptyBody}
                                >
                                    <Button
                                        variant="primary"
                                        title={t.chats.start}
                                        onPress={() => router.push("/new-chat")}
                                    />
                                </Message>
                            )
                        ) : failed ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.chats.failed.title}
                                body={t.chats.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <ListSkeleton screen />
                        )}
                    </EmptyPlace>
                }
            />
            {searching ? (
                <SearchResults
                    search={search}
                    chats={chats}
                    userId={userId}
                    times={times}
                    now={now}
                    renderChat={renderChat}
                />
            ) : null}
        </>
    );
}
