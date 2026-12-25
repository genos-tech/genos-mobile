import { type Href, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { EmptyPlace, Message as Notice } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { closeSwiped } from "@/components/swipe";
import { TEST_PRESSES } from "@/platform/test-press";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useChats } from "@/features/chats/use-chats";
import { retryData, useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { messageRoute } from "@shared/flags";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

import { FlaggedRow } from "./flagged-row";
import { useFlagActions, useFlags, useTell } from "./use-flags";

const keyOf = (id: string) => id;

/** The messages the person flagged for later, of all chats, newest flag first. */
export function FlaggedScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const broken = useDataState().status === "failed";
    const actions = useFlagActions();
    const state = useFlags();
    const { list } = useChats();
    const tell = useTell();
    const [pulled, setPulled] = useState(false);
    /**
     * Those that were open while this screen was. One that is done stays in its place, so that
     * the person sees what they did and can take it back.
     */
    const [seen, setSeen] = useState<string[]>([]);
    const open = state?.open;
    const added = open?.filter((id) => !seen.includes(id)) ?? [];
    if (added.length) setSeen([...added, ...seen]);

    const flags = state?.flags;
    const messages = state?.messages;
    const ids = useMemo(() => {
        const still = new Set(open);
        // One that was unflagged, or whose message is gone, is not shown any more.
        return seen.filter((id) => still.has(id) || flags?.get(id)?.completedAt);
    }, [seen, open, flags]);

    const ready = state?.status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const show = useCallback(
        (message: Message) => router.push(messageRoute(message) as Href),
        [router]
    );
    const mark = useCallback(
        (id: string, done: boolean) => {
            const outcome = done ? actions?.complete(id) : actions?.reopen(id);
            void outcome?.then(tell, () => tell("refused"));
        },
        [actions, tell]
    );
    const remind = useCallback((id: string) => router.push(`/remind?messageId=${id}`), [router]);
    const names = useMemo(
        () => new Map(list?.chats.map((chat) => [chat.id, chatName(chat, userId, t.chats.row)])),
        [list?.chats, userId, t]
    );

    const pull = async () => {
        setPulled(true);
        await actions?.refresh();
        setPulled(false);
    };
    const offline = list?.offline ? list.asOf : null;
    return (
        <FlatList
            data={ready ? ids : []}
            keyExtractor={keyOf}
            onScrollBeginDrag={closeSwiped}
            renderItem={({ item: id }) => {
                const message = messages?.get(id) ?? null;
                return (
                    <FlaggedRow
                        id={id}
                        message={message}
                        chat={message ? (names.get(message.channelId) ?? null) : null}
                        done={!!flags?.get(id)?.completedAt}
                        remindAt={state?.reminders.get(id) ?? null}
                        times={times}
                        now={now}
                        onOpen={show}
                        onMark={mark}
                        onRemind={remind}
                        testPress={TEST_PRESSES && id === ids[1] ? "flagged-swipe" : undefined}
                    />
                );
            }}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.background }}
            refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} />}
            ListHeaderComponent={
                ready && offline !== null ? (
                    <View
                        style={{
                            flexDirection: "row",
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.xs,
                        }}
                    >
                        <Pill
                            icon="wifi.slash"
                            text={format(t.flagged.offline, { time: times.moment(offline, now) })}
                        />
                    </View>
                ) : undefined
            }
            ListEmptyComponent={
                <EmptyPlace>
                    {ready ? (
                        <Notice
                            icon="flag"
                            title={t.flagged.empty.title}
                            body={t.flagged.empty.body}
                        />
                    ) : broken || state?.status === "failed" ? (
                        <Notice
                            icon="exclamationmark.circle"
                            title={t.flagged.failed.title}
                            body={t.flagged.failed.body}
                        >
                            <Button
                                title={t.error.retry}
                                onPress={() => (actions ? void actions.retry() : retryData())}
                            />
                        </Notice>
                    ) : (
                        <ListSkeleton screen />
                    )}
                </EmptyPlace>
            }
        />
    );
}
