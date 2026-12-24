import * as Clipboard from "expo-clipboard";
import { Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Message as Notice, MessageView } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { useChat, useDraft, useOfflineSince } from "@/features/chats/use-chats";
import { retryData } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { choose } from "@/platform/choose";
import { useSize } from "@/platform/size";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { compose } from "@shared/compose";
import { format } from "@shared/format";
import type { Unsent } from "@shared/messages";

import { ChatSkeleton } from "./chat-skeleton";
import { Composer } from "./composer";
import { type Item, isUnsent, type Me, MessageRow, sentAt } from "./message-row";
import { useRead, useRoom } from "./use-room";

/** A message taller than the screen counts as soon as it fills a tenth of it. */
const VIEWABILITY = { viewAreaCoveragePercentThreshold: 10, minimumViewTime: 250 };
/** Someone reading further up stays there when a message arrives. */
const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };

export function ChatScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const insets = useSafeAreaInsets();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const userId = account?.userId ?? "";
    const { room, state, data, broken } = useRoom(id);
    const chat = useChat(id);
    const offlineSince = useOfflineSince();
    const draft = useDraft(id);
    const seen = useRead(id);
    const list = useRef<FlatList<Item>>(null);
    const [fieldHeight, setFieldHeight] = useState(0);
    const fieldSize = useSize(({ height }) => setFieldHeight(height));
    const bottom = fieldHeight + spacing.sm;
    const place = useRef({ offset: 0, bottom });
    const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
        place.current.offset = e.contentOffset.y;
    };
    // The field became higher: the list moved by as much to keep its place, which would hide the
    // newest message. Its offset may already say so.
    useEffect(() => {
        const { offset, bottom: before } = place.current;
        place.current.bottom = bottom;
        if (offset <= KEEP_PLACE.autoscrollToTopThreshold + Math.max(0, bottom - before))
            list.current?.scrollToOffset({ offset: 0, animated: false });
    }, [bottom]);

    const { messages, unsent, status, older, newFrom } = state;
    const items = useMemo<Item[]>(() => [...unsent, ...messages], [unsent, messages]);
    const myName = account?.name ?? "";
    const me = useMemo<Me>(() => ({ userId, name: myName }), [userId, myName]);
    const name = chat ? chatName(chat, userId, t.chats.row) : t.detail.chat;
    const members =
        chat?.kind === ChatKind.people && Array.isArray(chat.members) ? chat.members.length : 0;

    const ready = status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const notSent = useCallback(
        (item: Unsent, text: string) =>
            choose(
                t.chat.notSentTitle,
                [
                    {
                        title: t.error.retry,
                        run: () => void data?.sync?.retry(item.correlationId),
                    },
                    { title: t.chat.copy, run: () => void Clipboard.setStringAsync(text) },
                    {
                        title: t.chat.delete,
                        destructive: true,
                        run: () => void data?.store.removeUnsent(item.correlationId),
                    },
                ],
                t.chat.cancel
            ),
        [t, data]
    );

    const toEnd = useRef(false);
    const send = async (text: string) => {
        const message = compose(text);
        if (!message) return;
        toEnd.current = true;
        await data?.sync?.write({ channelId: id, parentId: null, ...message });
    };
    // Once the new row is there: before that the list would move away from it again.
    useEffect(() => {
        if (!toEnd.current || !unsent.length) return;
        toEnd.current = false;
        list.current?.scrollToOffset({ offset: 0, animated: true });
    }, [unsent]);

    const renderItem = ({ item, index }: { item: Item; index: number }) => {
        const before = items[index + 1];
        const at = sentAt(item);
        // The first message that is loaded has no heading until it is known what is before it.
        const startsDay = before
            ? daysBetween(sentAt(before), at) !== 0
            : older === "end" || isUnsent(item);
        return (
            <MessageRow
                item={item}
                me={me}
                times={times}
                day={startsDay ? times.day(at, now) : null}
                isNew={!isUnsent(item) && item.id === newFrom}
                offline={offlineSince !== null}
                onNotSent={notSent}
            />
        );
    };

    const onViewable = useCallback(
        ({ viewableItems }: { viewableItems: { item: Item }[] }) => {
            const newest = viewableItems.find(({ item }) => !isUnsent(item))?.item;
            if (newest && !isUnsent(newest)) seen(newest);
        },
        [seen]
    );
    const keyOf = (item: Item) =>
        isUnsent(item) ? item.correlationId : (room?.keyOf(item) ?? item.id);

    const title = (
        <Stack.Screen
            options={{
                title: name,
                ...(members > 1 && {
                    headerTitle: () => (
                        <Title name={name} detail={format(t.chat.members, { count: members })} />
                    ),
                }),
            }}
        />
    );
    if (status === "gone") {
        return (
            <>
                {title}
                <MessageView
                    icon="bubble.left.and.bubble.right"
                    title={t.chat.gone.title}
                    body={t.chat.gone.body}
                />
            </>
        );
    }

    const failed = broken || status === "failed";
    const failure = (
        <Notice
            icon="exclamationmark.circle"
            title={t.chat.failed.title}
            body={t.chat.failed.body}
        >
            <Button
                title={t.error.retry}
                onPress={() => (broken ? retryData() : void room?.retry())}
            />
        </Notice>
    );
    return (
        <>
            {title}
            <KeyboardAvoidingView
                behavior="padding"
                automaticOffset
                // The room under the field for the home indicator is not needed with a keyboard.
                keyboardVerticalOffset={spacing.sm - insets.bottom}
                style={{ flex: 1, backgroundColor: colors.background }}
            >
                {offlineSince === null ? null : (
                    // Above the list, not over it: it would hide a name.
                    <View
                        style={{
                            alignItems: "center",
                            paddingVertical: spacing.sm,
                            paddingHorizontal: spacing.md,
                        }}
                    >
                        <Pill
                            icon="wifi.slash"
                            text={format(t.chat.offline, {
                                time: times.moment(offlineSince, now),
                            })}
                        />
                    </View>
                )}
                <View style={{ flex: 1 }}>
                    {items.length ? (
                        <FlatList
                            ref={list}
                            inverted
                            data={items}
                            keyExtractor={keyOf}
                            renderItem={renderItem}
                            initialNumToRender={15}
                            onEndReached={() => void room?.loadOlder()}
                            onEndReachedThreshold={1.5}
                            onViewableItemsChanged={onViewable}
                            viewabilityConfig={VIEWABILITY}
                            maintainVisibleContentPosition={KEEP_PLACE}
                            onScroll={onScroll}
                            scrollEventThrottle={100}
                            keyboardDismissMode="interactive"
                            keyboardShouldPersistTaps="handled"
                            // Upside down, so its start is at the bottom.
                            contentContainerStyle={{
                                paddingTop: bottom,
                                paddingBottom: spacing.sm,
                            }}
                            scrollIndicatorInsets={{ top: bottom }}
                            ListFooterComponent={
                                !messages.length && !ready ? (
                                    // Something was written before the chat could be loaded.
                                    failed ? (
                                        failure
                                    ) : (
                                        <ActivityIndicator
                                            accessibilityLabel={t.loading}
                                            style={{ padding: spacing.md }}
                                        />
                                    )
                                ) : older === "loading" ? (
                                    <ActivityIndicator
                                        accessibilityLabel={t.loading}
                                        style={{ padding: spacing.md }}
                                    />
                                ) : older === "failed" ? (
                                    <View
                                        style={{
                                            alignItems: "center",
                                            gap: spacing.sm,
                                            padding: spacing.md,
                                        }}
                                    >
                                        <ThemedText variant="footnote">
                                            {t.chat.olderFailed}
                                        </ThemedText>
                                        <Button
                                            title={t.error.retry}
                                            onPress={() => void room?.loadOlder()}
                                        />
                                    </View>
                                ) : undefined
                            }
                        />
                    ) : (
                        <View style={{ flex: 1, paddingBottom: bottom }}>
                            {failed ? (
                                failure
                            ) : ready ? (
                                <Start name={name} direct={chat?.kind === ChatKind.direct} />
                            ) : (
                                <ChatSkeleton />
                            )}
                        </View>
                    )}
                    {data ? (
                        <View
                            {...fieldSize}
                            style={{
                                position: "absolute",
                                bottom: 0,
                                start: 0,
                                end: 0,
                                paddingHorizontal: 12,
                                paddingTop: spacing.sm,
                                paddingBottom: Math.max(insets.bottom, spacing.sm),
                            }}
                        >
                            <Composer
                                draft={draft}
                                onDraft={(text) => void data.chats.saveDraft(id, text)}
                                onSend={send}
                            />
                        </View>
                    ) : null}
                </View>
            </KeyboardAvoidingView>
        </>
    );
}

function Title({ name, detail }: { name: string; detail: string }) {
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${name}, ${detail}`}
            style={{ alignItems: "center" }}
        >
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
            <ThemedText variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {detail}
            </ThemedText>
        </View>
    );
}

/** A chat in which nothing was written yet. */
function Start({ name, direct }: { name: string; direct: boolean }) {
    const t = useMessages();
    return (
        <View
            style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                gap: spacing.md,
                padding: spacing.lg,
            }}
        >
            <Avatar name={name} kind={direct ? "person" : "group"} size={84} />
            <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                {format(direct ? t.chat.emptyDirect : t.chat.emptyGroup, { name })}
            </ThemedText>
        </View>
    );
}
