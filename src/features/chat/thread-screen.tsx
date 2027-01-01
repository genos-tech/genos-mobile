import { Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    StyleSheet,
    View,
} from "react-native";

import { Button } from "@/components/button";
import { Menu } from "@/components/menu";
import { MessageView } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useUnlisted } from "@/features/chat-page/use-chat-profile";
import { useChat, useOfflineSince } from "@/features/chats/use-chats";
import { retryData } from "@/features/data/data";
import { BlockedBar, usePartner } from "@/features/safety/blocked-partner";
import { useFolds } from "@/features/safety/use-folds";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { announce, readFrom } from "@/platform/screen-reader";
import { useSize } from "@/platform/size";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { chatName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";

import { MessageField } from "./composer";
import { BarTitle, Conversation } from "./conversation";
import { joins } from "./message-groups";
import { type Item, isUnsent, type Me, MessageRow, sentAt } from "./message-row";
import { ReadOnly } from "./read-only";
import { ThreadLinkRows } from "./thread-links";
import { useMessageActions } from "./use-message-actions";
import { usePlace } from "./use-place";
import { useRead, useThread } from "./use-room";
import { useThreadLinks } from "./use-thread-links";
import { writeMessage } from "./write-message";

const VIEWABILITY = { viewAreaCoveragePercentThreshold: 10, minimumViewTime: 250 };
/** This close to the end, a new reply comes into view by itself. */
const NEAR_END = 80;

/** One message and what was answered to it, from the top down. */
export function ThreadScreen({
    chatId,
    rootId,
    messageId,
    onReady,
}: {
    chatId: string;
    rootId: string;
    /** Opens the thread at this message, and marks it. */
    messageId?: string;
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
    const unlisted = useUnlisted(chatId);
    const archived = !!unlisted?.archived;
    const offline = useOfflineSince() !== null;
    const { thread, state, data, broken } = useThread(chatId, rootId);
    const { menu, rows, editing, stopEditing, save, copied, ...acts } = useMessageActions(
        me,
        times,
        undefined,
        archived,
        state.replies.length ? rootId : undefined
    );
    const seen = useRead(chatId, rootId);
    const { root, replies, unsent, status, missing, older, complete } = state;

    const items = useMemo<Item[]>(
        () => [...[...replies].reverse(), ...[...unsent].reverse()],
        [replies, unsent]
    );
    const written = useMemo(() => (root ? [root, ...replies] : replies), [root, replies]);
    const partner = usePartner(chat, unlisted);
    /** Oldest first, as folding reads them; the replies come newest first. */
    const dated = useMemo(() => {
        const oldest = [...replies].reverse();
        return (root ? [root, ...oldest] : oldest).map((message, i, all) => ({
            message,
            // A run ends at the line under the first message, and where a new day begins.
            newDay: i < 2 || daysBetween(sentAt(all[i - 1]!), sentAt(message)) !== 0,
        }));
    }, [root, replies]);
    const foldOf = useFolds(dated, (chat ?? unlisted)?.kind, messageId);
    const ready = status === "ready";
    const list = useRef<FlatList<Item>>(null);
    const found = items.findIndex((item) => !isUnsent(item) && item.id === messageId);
    // Older replies that are still on their way would move it again.
    const here = ready && found >= 0 && older !== "loading";
    const placing = usePlace(list, here ? found : null);
    const { placed, scrolled, drawn, mark } = placing;
    const atRoot = ready && messageId === rootId;
    useEffect(() => (atRoot ? readFrom(() => mark.current) : undefined), [atRoot, mark]);
    const lost =
        messageId && complete && ready && found < 0 && messageId !== rootId
            ? t.chat.target.missing
            : null;
    useEffect(() => {
        if (lost) announce(lost);
    }, [lost]);
    const shown = ready && (!here || placed);
    useEffect(() => {
        if (shown) onReady?.();
    }, [shown, onReady]);

    const place = useRef({
        sent: false,
        atEnd: false,
        height: 0,
        content: 0,
        newest: undefined as string | undefined,
    });
    const listSize = useSize(({ height }) => {
        place.current.height = height;
    }, list);
    /** A screen or more down: older replies that arrive then do not move what is being read. */
    const [deep, setDeep] = useState(false);
    const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrolled(e);
        const left = e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y;
        place.current.atEnd = left < NEAR_END;
        setDeep(e.contentOffset.y > e.layoutMeasurement.height);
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
        drawn(content);
        if (!ready || (known !== undefined && !grew)) return;
        place.current.newest = newest;
        if (known === undefined || known === newest) return;
        if (!(sent || atEnd || before <= height)) return;
        place.current.sent = false;
        list.current?.scrollToEnd({ animated: true });
    };

    const send = async (
        text: string,
        people: Person[],
        emoji: NamedPicture[],
        alsoInChannel?: boolean
    ) => {
        place.current.sent = true;
        const field = {
            key: rootId,
            channelId: chatId,
            parentId: rootId,
            ...(alsoInChannel && { alsoInChannel }),
        };
        await writeMessage(data, field, text, people, emoji);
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
        // A line stands between the message and its first reply.
        const above = items[index - 1];
        const joined =
            !startsDay &&
            // Who wrote it is said again under a message that is folded away.
            !(above && !isUnsent(above) && foldOf(above.id)?.hidden) &&
            joins(above, item, { me: userId, thread: true });
        return (
            <MessageRow
                item={item}
                me={me}
                times={times}
                day={startsDay ? times.day(at, now) : null}
                isNew={false}
                joined={joined}
                found={index === found}
                onFound={placing.measured}
                mark={placing.mark}
                offline={offline}
                on={rows}
                fold={isUnsent(item) ? null : foldOf(item.id)}
            />
        );
    };

    const name = chat ? chatName(chat, userId, t.chats.row) : t.detail.chat;
    const links = useThreadLinks({
        data,
        root,
        kind: (chat ?? unlisted)?.kind,
        chatName: name,
        archived,
        offline,
        onCopyLink: (message) => void acts.copyLink(message),
        onMakeTask: acts.makeTask,
        onMessage: rows.menu,
    });
    const title = (
        <Stack.Screen
            options={{
                title: t.chat.thread.title,
                headerTitle: () => (
                    <BarTitle
                        name={t.chat.thread.title}
                        detail={name}
                        muted={links.muted ? t.chats.row.muted : null}
                    />
                ),
                headerRight:
                    root && status !== "gone"
                        ? () => (
                              <Menu
                                  label={t.chat.thread.menu}
                                  items={links.items}
                                  disabled={links.making}
                                  testPress="thread-menu"
                                  style={{ width: MIN_TOUCH, height: MIN_TOUCH }}
                              >
                                  {(pressed) => (
                                      <View
                                          style={{
                                              // Of its own: what is around it has no height
                                              // to fill, and the bar cuts off what is outside.
                                              width: MIN_TOUCH,
                                              height: MIN_TOUCH,
                                              alignItems: "center",
                                              justifyContent: "center",
                                              opacity: pressed ? 0.5 : 1,
                                          }}
                                      >
                                          {links.making ? (
                                              <ActivityIndicator color={colors.textSecondary} />
                                          ) : (
                                              <SymbolView
                                                  name="ellipsis"
                                                  tintColor={colors.text}
                                                  size={22}
                                              />
                                          )}
                                      </View>
                                  )}
                              </Menu>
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
                notice={copied ?? lost}
                noticeIcon={copied ? "link" : undefined}
                field={
                    unlisted && archived ? (
                        <ReadOnly chat={unlisted} />
                    ) : data && partner?.blocked && !editing ? (
                        <BlockedBar person={partner} />
                    ) : data ? (
                        <MessageField
                            data={data}
                            channelId={chatId}
                            draftKey={rootId}
                            messages={written}
                            placeholder={t.chat.thread.reply}
                            onSend={send}
                            // A project's chat takes replies only in their threads.
                            reply={!!chat && chat.kind !== ChatKind.project}
                            editing={editing}
                            onSave={save}
                            onStopEditing={stopEditing}
                        />
                    ) : null
                }
            >
                {(covered) => (
                    <FlatList
                        {...listSize}
                        testID="thread"
                        data={items}
                        keyExtractor={keyOf}
                        renderItem={renderItem}
                        onScrollToIndexFailed={placing.failed}
                        // Four screens each way: pictures further off give their memory back.
                        windowSize={9}
                        onViewableItemsChanged={onViewable}
                        viewabilityConfig={VIEWABILITY}
                        onScroll={onScroll}
                        scrollEventThrottle={100}
                        onContentSizeChange={onContentSize}
                        maintainVisibleContentPosition={
                            deep ? { minIndexForVisible: 0 } : undefined
                        }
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
                                        found={messageId === rootId}
                                        mark={placing.mark}
                                        offline={offline}
                                        on={rows}
                                        fold={foldOf(root.id)}
                                    />
                                    <ThreadLinkRows tasks={links.tasks} note={links.note} />
                                    {count ? (
                                        <Divider
                                            label={format(t.chat.thread.replies, { count })}
                                        />
                                    ) : null}
                                    {!missing || !ready ? null : older === "loading" ? (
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
                                                {t.chat.thread.olderFailed}
                                            </ThemedText>
                                            <Button
                                                title={t.error.retry}
                                                onPress={() => void thread?.retry()}
                                            />
                                        </View>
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
