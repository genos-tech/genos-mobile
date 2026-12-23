import { Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
    ActivityIndicator,
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    Pressable,
    StyleSheet,
    View,
} from "react-native";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useChat, useOfflineSince } from "@/features/chats/use-chats";
import { retryData } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { compose } from "@shared/compose";
import { format } from "@shared/format";
import type { Person } from "@shared/mentions";

import { MessageField } from "./composer";
import { BarTitle, Conversation } from "./conversation";
import { type Item, isUnsent, type Me, MessageRow, sentAt } from "./message-row";
import { useMessageActions } from "./use-message-actions";
import { useRead, useThread } from "./use-room";

const VIEWABILITY = { viewAreaCoveragePercentThreshold: 10, minimumViewTime: 250 };
/** This close to the end, a new reply comes into view by itself. */
const NEAR_END = 80;

/** One message and what was answered to it, from the top down. */
export function ThreadScreen({
    chatId,
    rootId,
    onReady,
}: {
    chatId: string;
    rootId: string;
    onReady?: () => void;
}) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const userId = account?.userId ?? "";
    const myName = account?.name ?? "";
    const me = useMemo<Me>(() => ({ userId, name: myName }), [userId, myName]);
    const chat = useChat(chatId);
    const offline = useOfflineSince() !== null;
    const { thread, state, data, broken } = useThread(chatId, rootId);
    const { menu, rows, editing, stopEditing, save } = useMessageActions(me, times);
    const seen = useRead(chatId, rootId);
    const { root, replies, unsent, status, missing } = state;

    const items = useMemo<Item[]>(
        () => [...[...replies].reverse(), ...[...unsent].reverse()],
        [replies, unsent]
    );
    const written = useMemo(() => (root ? [root, ...replies] : replies), [root, replies]);
    const ready = status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const list = useRef<FlatList<Item>>(null);
    const place = useRef({
        sent: false,
        atEnd: false,
        height: 0,
        content: 0,
        newest: undefined as string | undefined,
    });
    const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const left = e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y;
        place.current.atEnd = left < NEAR_END;
    };
    const keyOf = (item: Item) =>
        isUnsent(item) ? item.correlationId : (thread?.keyOf(item) ?? item.id);
    const last = items.at(-1);
    const newest = last ? keyOf(last) : "";
    /** Follows a new reply. A thread that was just opened stays at the message it is about. */
    const onContentSize = (_: number, content: number) => {
        const { sent, atEnd, height, content: before, newest: known } = place.current;
        const grew = content > before;
        place.current.content = content;
        if (!ready || (known !== undefined && !grew)) return;
        place.current.newest = newest;
        if (known === undefined || known === newest) return;
        if (!(sent || atEnd || before <= height)) return;
        place.current.sent = false;
        list.current?.scrollToEnd({ animated: true });
    };

    const send = async (text: string, people: Person[]) => {
        const message = compose(text, people);
        if (!message) return;
        place.current.sent = true;
        await data?.sync?.write({ channelId: chatId, parentId: rootId, ...message });
    };
    const onViewable = useCallback(
        ({ viewableItems }: { viewableItems: { item: Item }[] }) => {
            const newest = viewableItems.findLast(({ item }) => !isUnsent(item))?.item;
            if (newest && !isUnsent(newest)) seen(newest);
        },
        [seen]
    );

    const renderItem = ({ item, index }: { item: Item; index: number }) => {
        const before = items[index - 1] ?? root;
        const at = sentAt(item);
        const startsDay = before && daysBetween(sentAt(before), at) !== 0;
        return (
            <MessageRow
                item={item}
                me={me}
                times={times}
                day={startsDay ? times.day(at, now) : null}
                isNew={false}
                offline={offline}
                on={rows}
            />
        );
    };

    const name = chat ? chatName(chat, userId, t.chats.row) : t.detail.chat;
    const title = (
        <Stack.Screen
            options={{
                title: t.chat.thread.title,
                headerTitle: () => <BarTitle name={t.chat.thread.title} detail={name} />,
                headerRight:
                    root && status !== "gone"
                        ? () => (
                              <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={t.chat.menu}
                                  onPress={() => rows.menu(root)}
                                  style={({ pressed }) => ({
                                      width: MIN_TOUCH,
                                      height: MIN_TOUCH,
                                      alignItems: "center",
                                      justifyContent: "center",
                                      opacity: pressed ? 0.5 : 1,
                                  })}
                              >
                                  <SymbolView name="ellipsis" tintColor={colors.text} size={22} />
                              </Pressable>
                          )
                        : undefined,
            }}
        />
    );
    if (status === "gone") {
        return (
            <>
                {title}
                <MessageView
                    icon="bubble.left.and.bubble.right"
                    title={t.chat.thread.gone.title}
                    body={t.chat.thread.gone.body}
                />
            </>
        );
    }

    const failed = broken || status === "failed";
    const count = replies.length + missing;
    const below = failed ? (
        <MessageView
            icon="exclamationmark.circle"
            title={t.chat.thread.failed.title}
            body={t.chat.thread.failed.body}
        >
            <Button
                title={t.error.retry}
                onPress={() => (broken ? retryData() : void thread?.retry())}
            />
        </MessageView>
    ) : ready ? (
        items.length || missing ? undefined : (
            <ThemedText variant="secondary" style={{ padding: spacing.lg, textAlign: "center" }}>
                {t.chat.thread.none}
            </ThemedText>
        )
    ) : (
        <ActivityIndicator accessibilityLabel={t.loading} style={{ padding: spacing.lg }} />
    );
    return (
        <>
            {title}
            <Conversation
                field={
                    data ? (
                        <MessageField
                            data={data}
                            channelId={chatId}
                            draftKey={rootId}
                            messages={written}
                            placeholder={t.chat.thread.reply}
                            onSend={send}
                            editing={editing}
                            onSave={save}
                            onStopEditing={stopEditing}
                        />
                    ) : null
                }
            >
                {(covered) => (
                    <FlatList
                        ref={list}
                        testID="thread"
                        data={items}
                        keyExtractor={keyOf}
                        renderItem={renderItem}
                        // Four screens each way: pictures further off give their memory back.
                        windowSize={9}
                        onViewableItemsChanged={onViewable}
                        viewabilityConfig={VIEWABILITY}
                        onLayout={(event) => {
                            place.current.height = event.nativeEvent.layout.height;
                        }}
                        onScroll={onScroll}
                        scrollEventThrottle={100}
                        onContentSizeChange={onContentSize}
                        keyboardDismissMode="interactive"
                        keyboardShouldPersistTaps="handled"
                        contentInsetAdjustmentBehavior="automatic"
                        contentContainerStyle={{
                            paddingTop: spacing.sm,
                            paddingBottom: covered,
                        }}
                        scrollIndicatorInsets={{ bottom: covered }}
                        ListHeaderComponent={
                            root ? (
                                <>
                                    <MessageRow
                                        item={root}
                                        me={me}
                                        times={times}
                                        // Most threads are from today, which needs no words.
                                        day={
                                            daysBetween(sentAt(root), now)
                                                ? times.day(sentAt(root), now)
                                                : null
                                        }
                                        isNew={false}
                                        offline={offline}
                                        on={rows}
                                    />
                                    {count ? (
                                        <Divider
                                            label={format(t.chat.thread.replies, { count })}
                                        />
                                    ) : null}
                                    {missing && ready ? (
                                        <ThemedText
                                            variant="footnote"
                                            style={{
                                                paddingHorizontal: spacing.lg,
                                                paddingVertical: spacing.sm,
                                                textAlign: "center",
                                            }}
                                        >
                                            {format(t.chat.thread.missing, { count: missing })}
                                        </ThemedText>
                                    ) : null}
                                </>
                            ) : undefined
                        }
                        ListFooterComponent={below}
                    />
                )}
            </Conversation>
            {menu}
        </>
    );
}

function Divider({ label }: { label: string }) {
    const line = (
        <View
            style={{
                flex: 1,
                height: StyleSheet.hairlineWidth,
                backgroundColor: colors.separator,
            }}
        />
    );
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={label}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
            }}
        >
            {line}
            <ThemedText variant="footnote" style={{ fontWeight: "600" }}>
                {label}
            </ThemedText>
            {line}
        </View>
    );
}
