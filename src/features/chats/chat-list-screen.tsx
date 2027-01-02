import { UndoBar } from "@/components/undo";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { useChoice } from "@/features/choices/choices";
import { MovingList } from "@/components/moving-list";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { FlaggedLink } from "@/features/flags/flagged-link";
import { useMessages } from "@/i18n";
import { showListMoving } from "@/features/navigation/list-moving";
import { useTimes } from "@/i18n/time";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { useBlockedIds } from "@/features/safety/use-safety";
import { TeamName } from "@/features/teams/team-name";
import { FILTERS, quieted } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import { format } from "@shared/format";

import { FilterChips } from "./filter-chips";
import { ListSkeleton } from "./list-skeleton";
import { useChatRow } from "./use-chat-row";
import { useChats } from "./use-chats";

const NO_CHATS: Chat[] = [];
const keyOf = (chat: Chat) => chat.id;

export function ChatListScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const { list, failed, refresh, retry } = useChats();
    const [filter, setFilter] = useChoice("chatFilter");
    const [pulled, setPulled] = useState(false);

    /** The one whose actions the simulator job takes a picture of. */
    const swiped = TEST_PRESSES ? list?.chats[1]?.id : undefined;
    const { renderChat, peek } = useChatRow(list, swiped);
    const renderItem = useCallback(({ item }: { item: Chat }) => renderChat(item), [renderChat]);

    const ready = list?.status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    const chats = list?.chats ?? NO_CHATS;
    const unreadChat = chats.find(({ unreadCount }) => unreadCount > 0) ?? chats[0];
    useTestPress("chat-peek", unreadChat ? () => peek(unreadChat.id) : null);
    useTestPress("chats-scrolling", ready ? showListMoving : null);
    const blocked = useBlockedIds();
    const shown =
        filter === "all" ? chats : chats.filter((chat) => FILTERS[filter](quieted(chat, blocked)));
    const offline = ready && list.offline && list.asOf !== null ? list.asOf : null;

    const pull = async () => {
        setPulled(true);
        await refresh();
        setPulled(false);
    };

    return (
        <>
            <MovingList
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
                    <>
                        <TeamName />
                        {ready && chats.length ? (
                            <View style={{ gap: spacing.xs, paddingBottom: spacing.xs }}>
                                <FilterChips value={filter} onChange={setFilter} />
                                {offline === null ? null : (
                                    <View
                                        style={{
                                            flexDirection: "row",
                                            paddingHorizontal: spacing.md,
                                        }}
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
                        ) : null}
                    </>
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
            <UndoBar />
        </>
    );
}
