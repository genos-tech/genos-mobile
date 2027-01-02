import { router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    Pressable,
    StyleSheet,
    View,
} from "react-native";

import { Avatar } from "@/components/avatar";
import { BarLink } from "@/components/bar-link";
import { Button } from "@/components/button";
import { Message as Notice } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useHiddenAfter, useUnlisted } from "@/features/chat-page/use-chat-profile";
import { usePins } from "@/features/chat-page/use-pins";
import { NotInChat } from "@/features/chats/not-in-chat";
import { useChat, useOfflineSince } from "@/features/chats/use-chats";
import { useHuddlesOn } from "@/features/huddle/huddle";
import { HuddleButton, useInThisCall } from "@/features/huddle/huddle-button";
import { LiveBar } from "@/features/huddle/live-bar";
import { Face } from "@/features/people/face";
import { chatPicture } from "@/features/pictures/use-picture";
import { BlockedBar, usePartner } from "@/features/safety/blocked-partner";
import { useFolds } from "@/features/safety/use-folds";
import { retryData } from "@/features/data/data";
import { SearchBar } from "@/features/search/search-bar";
import { SearchResults } from "@/features/search/search-results";
import { useSearch } from "@/features/search/use-search";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { daysBetween, useTimes } from "@/i18n/time";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { chatName, partnerId } from "@shared/chat-row";
import { profileName } from "@shared/chat-profile";
import { type Chat, ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import type { Message } from "@shared/messages";

import { ChatSkeleton } from "./chat-skeleton";
import { MessageField } from "./composer";
import { BarTitle, Conversation } from "./conversation";
import { joins } from "./message-groups";
import { type Item, isUnsent, type Me, MessageRow, sentAt } from "./message-row";
import { ReadOnly } from "./read-only";
import { useMessageActions } from "./use-message-actions";
import { usePlace } from "./use-place";
import { useOpened, useRead, useRoom } from "./use-room";
import { TaskRunCard } from "./task-run-card";
import { type TaskRun, taskRuns } from "./task-runs";
import { writeMessage } from "./write-message";

/** A message taller than the screen counts as soon as it fills a tenth of it. */
const VIEWABILITY = { viewAreaCoveragePercentThreshold: 10, minimumViewTime: 250 };
/** Someone reading further up stays there when a message arrives. */
const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };
const NO_CHATS: Chat[] = [];
/** The same where the newest messages are not loaded: what arrives there is only the next page. */
const KEEP_INSIDE = { minIndexForVisible: 0 };

/** Where tasks are not folded: every chat that is no project's. */
const NO_RUNS = { runs: new Map<string, TaskRun>(), inside: new Set<string>() };

export function ChatScreen({
    id,
    messageId,
    onReady,
}: {
    id: string;
    /** Opens the chat at this message, and marks it. */
    messageId?: string;
    onReady?: () => void;
}) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const session = useSessionState();
    const account = session.status === "signed-in" ? session.account : null;
    const userId = account?.userId ?? "";
    /** Until the person goes to the newest messages. */
    const [at, setAt] = useState(messageId);
    const { room, state, data, broken } = useRoom(id, at);
    const chat = useChat(id);
    const unlisted = useUnlisted(id);
    const archived = !!unlisted?.archived;
    // Not in an archived chat: nothing can be pinned there.
    usePins(id, chat !== null || (!!unlisted && !archived));
    const offlineSince = useOfflineSince();
    const seen = useRead(id, undefined, at !== undefined);
    useOpened(id);
    const list = useRef<FlatList<Item>>(null);
    const offset = useRef(0);
    // The list moved by as much to keep its place, which would hide the newest message. Its offset
    // may already say so.
    const onFieldGrew = useCallback((by: number) => {
        if (inside.current) return;
        if (offset.current <= KEEP_PLACE.autoscrollToTopThreshold + Math.max(0, by))
            list.current?.scrollToOffset({ offset: 0, animated: false });
    }, []);

    const { messages, unsent, status, older, newer, target, newFrom, threads, failedIn } = state;
    /** At the end of what can be read. */
    const hiddenAfter = useHiddenAfter(id, older === "end");
    // What is not sent yet comes after the newest message, wherever that is.
    const items = useMemo<Item[]>(
        () => (newer === "end" ? [...unsent, ...messages] : messages),
        [newer, unsent, messages]
    );
    const found = useMemo(
        () =>
            target === "here" ? items.findIndex((item) => !isUnsent(item) && item.id === at) : -1,
        [target, items, at]
    );
    const place = usePlace(list, found < 0 ? null : found, true, target !== "here");
    const { placed, scrolled, drawn } = place;
    /** On its way to the message, which can also be deleted while it is there. */
    const moving = found >= 0 && !placed;
    const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = e.contentOffset.y;
        scrolled(e);
    };
    /** Not at the message yet, or not down to the newest ones: nothing else may move the list. */
    const inside = useRef(at !== undefined);
    const [follows, setFollows] = useState(at === undefined);
    const atEnd = newer === "end" && !moving && target !== "looking";
    useEffect(() => {
        // One drawing later than the last page: it must not pull the list down with it.
        const timer = setTimeout(() => {
            inside.current = !atEnd;
            setFollows(atEnd);
        });
        return () => clearTimeout(timer);
    }, [atEnd]);
    const search = useSearch(id);
    const [searching, setSearching] = useState(false);
    /** The cards that show all their tasks, by the ids of the tasks they had then. */
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    const missing = target === "missing" ? t.chat.target.missing : null;
    useEffect(() => {
        if (missing) announce(missing);
    }, [missing]);
    const myName = account?.name ?? "";
    const me = useMemo<Me>(() => ({ userId, name: myName }), [userId, myName]);
    const partner = usePartner(chat, unlisted);
    /** Oldest first, with where a new day begins: a run of folded messages ends there. */
    const dated = useMemo(() => {
        const oldest = [...messages].reverse();
        return oldest.map((message, i) => ({
            message,
            newDay: i === 0 || daysBetween(sentAt(oldest[i - 1]!), sentAt(message)) !== 0,
        }));
    }, [messages]);
    const foldOf = useFolds(dated, (chat ?? unlisted)?.kind, at);
    const name = chat
        ? chatName(chat, userId, t.chats.row)
        : unlisted
          ? profileName(unlisted, userId, t.chats.row)
          : t.detail.chat;
    const listed = chat?.kind === ChatKind.people && Array.isArray(chat.members);
    const members =
        chat?.kind === ChatKind.direct
            ? 0
            : (chat?.memberCount ?? (listed ? (chat.members as unknown[]).length : 0));

    /** The message it was opened at is not on the screen yet. */
    const away = target === "looking" || target === "far" || target === "failed";
    const ready = status === "ready" && !away && !moving;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const openThread = useCallback(
        (message: Message) =>
            router.push(`/chat/${id}/thread/${message.threadRootId ?? message.id}`),
        [id]
    );
    const { menu, rows, reportItems, openAt, editing, stopEditing, save, copied } =
        useMessageActions(me, times, openThread, archived);
    const newest = messages[0];
    useTestPress("message-menu", newest ? () => rows.menu(newest) : null);
    // Report and block, for the pictures: the newest message that can be reported.
    const theirs = messages.find((message) => reportItems(message).length > 0);
    useTestPress("safety-menu", theirs ? () => rows.menu(theirs) : null);
    useTestPress("safety-report", theirs ? () => reportItems(theirs)[0]!.run() : null);
    useTestPress("reactions", newest ? () => rows.who(newest) : null);
    // Everybody else leaves and the chat gets a new name, for the picture of the bar.
    useTestPress(
        "chat-alone",
        data && chat && members > 1
            ? () =>
                  data.chats.onEvent("channel.updated", {
                      ...chat,
                      title: `${name} 2`,
                      memberCount: 1,
                  })
            : null
    );
    // Out of the chat, for the picture of what a link to a group one is not in shows.
    useTestPress(
        "chat-left",
        data && chat
            ? () => data.chats.onEvent("channel.member_removed", { channelId: id, userId })
            : null
    );
    const answered = messages.find(({ replyCount }) => Number(replyCount) > 0);
    useTestPress("flagged-menu", answered ? () => rows.menu(answered) : null);
    useTestPress("message-menu-keep", answered ? () => openAt(answered, "keep") : null);
    useTestPress("message-menu-more", newest ? () => openAt(newest, "more") : null);

    const toEnd = useRef(false);
    const send = async (text: string, people: Person[], emoji: NamedPicture[]) => {
        toEnd.current = true;
        await writeMessage(data, { key: id, channelId: id, parentId: null }, text, people, emoji);
        if (newer !== "end") setAt(undefined);
    };
    // Once the new row is there: before that the list would move away from it again.
    useEffect(() => {
        if (!toEnd.current || !unsent.length) return;
        toEnd.current = false;
        list.current?.scrollToOffset({ offset: 0, animated: true });
    }, [unsent]);

    // The first message that is loaded has no heading until it is known what is before it.
    const startsDayAt = (index: number) => {
        const before = items[index + 1];
        const item = items[index]!;
        return before
            ? daysBetween(sentAt(before), sentAt(item)) !== 0
            : older === "end" || isUnsent(item);
    };
    // In a project's chat, what an AI app made one after another is one card.
    const { runs, inside: folded } =
        (chat ?? unlisted)?.kind === ChatKind.project
            ? taskRuns(items, {
                  startsDay: startsDayAt,
                  newFrom,
                  apart: (message) =>
                      message.id === at ||
                      foldOf(message.id) !== null ||
                      // Its row says that a reply was not sent, which a card has no place for.
                      failedIn.includes(message.id),
              })
            : NO_RUNS;

    const renderItem = ({ item, index }: { item: Item; index: number }) => {
        const before = items[index + 1];
        const at = sentAt(item);
        const startsDay = startsDayAt(index);
        if (!isUnsent(item) && folded.has(item.id)) return null;
        const run = isUnsent(item) ? undefined : runs.get(item.id);
        if (run) {
            const ids = run.messages.map((one) => one.id);
            const open = ids.some((one) => opened.has(one));
            return (
                <TaskRunCard
                    run={run}
                    me={me}
                    times={times}
                    day={
                        run.startsDay ? times.day(Date.parse(run.messages[0]!.tsSent), now) : null
                    }
                    open={open}
                    onToggle={() =>
                        setOpened((was) => {
                            const next = new Set(was);
                            ids.forEach((one) => (open ? next.delete(one) : next.add(one)));
                            return next;
                        })
                    }
                    onMenu={rows.menu}
                />
            );
        }
        const thread = isUnsent(item) ? undefined : threads[item.id];
        const isNew = !isUnsent(item) && item.id === newFrom;
        return (
            <MessageRow
                item={item}
                me={me}
                times={times}
                day={startsDay ? times.day(at, now) : null}
                isNew={isNew}
                joined={
                    !startsDay &&
                    !isNew &&
                    // Who wrote it is said again under a message that is folded away.
                    !(before && !isUnsent(before) && foldOf(before.id)?.hidden) &&
                    joins(before, item, { me: userId, kind: (chat ?? unlisted)?.kind })
                }
                found={index === found}
                onFound={place.measured}
                mark={place.mark}
                offline={offlineSince !== null}
                on={rows}
                fold={isUnsent(item) ? null : foldOf(item.id)}
                thread={thread}
                failedReply={!isUnsent(item) && failedIn.includes(item.id)}
                lastReply={thread ? times.moment(Date.parse(thread.last), now) : null}
            />
        );
    };

    // The row of a card stands for all its tasks: seeing it is seeing the newest of them.
    const cards = useRef(NO_RUNS.runs);
    const inView = useRef<string>(undefined);
    const toldOf = useRef<string>(undefined);
    useEffect(() => {
        cards.current = runs;
        // A card on the screen that grew: the list tells nothing, its rows in view are the same.
        const grown = inView.current ? runs.get(inView.current)?.messages.at(-1) : undefined;
        if (!grown || grown.id === toldOf.current) return;
        toldOf.current = grown.id;
        seen(grown);
    });
    const onViewable = useCallback(
        ({ viewableItems }: { viewableItems: { item: Item }[] }) => {
            const newest = viewableItems.find(({ item }) => !isUnsent(item))?.item;
            if (!newest || isUnsent(newest)) return;
            inView.current = newest.id;
            seen(cards.current.get(newest.id)?.messages.at(-1) ?? newest);
        },
        [seen]
    );
    const keyOf = (item: Item) =>
        isUnsent(item) ? item.correlationId : (room?.keyOf(item) ?? item.id);

    // Not alone with oneself, nor where nothing can be written any more.
    const alone = chat?.kind === ChatKind.direct && [null, userId].includes(partnerId(chat));
    const inThisCall = useInThisCall(id);
    const huddles = useHuddlesOn() && chat !== null && !archived && !alone && !partner?.blocked;
    const detail = members > 1 ? format(t.chat.members, { count: members }) : undefined;
    const title = (
        <Stack.Screen
            options={{
                title: name,
                // Always named: options are laid over the earlier ones, so a key left out stays.
                headerTitle:
                    chat || unlisted
                        ? () => (
                              <BarLink
                                  to={`/chat/${id}/profile`}
                                  name={[name, detail].filter(Boolean).join(", ")}
                                  hint={t.chatPage.about}
                                  buttons={huddles ? TWO_BUTTONS : undefined}
                              >
                                  <BarTitle
                                      name={name}
                                      detail={detail}
                                      picture={
                                          <Avatar
                                              name={name}
                                              kind={kindOf(chat ?? unlisted)}
                                              size={BAR_PICTURE}
                                              {...(chat
                                                  ? chatPicture(chat)
                                                  : {
                                                        userId: unlisted?.partner?.userId,
                                                        path:
                                                            unlisted?.partner?.picture ||
                                                            unlisted?.picture,
                                                    })}
                                          />
                                      }
                                  />
                              </BarLink>
                          )
                        : undefined,
                headerRight:
                    huddles && status !== "gone" && !inThisCall
                        ? () => <HuddleButton channelId={id} />
                        : undefined,
            }}
        />
    );
    if (status === "gone") {
        return (
            <>
                {title}
                <NotInChat id={id} />
            </>
        );
    }

    const failed = broken || status === "failed";
    const showNewest = <Button title={t.chat.target.newest} onPress={() => setAt(undefined)} />;
    const lost = target === "far" ? t.chat.target.far : t.chat.target.failed;
    const failure = away ? (
        <Notice icon="exclamationmark.circle" title={lost.title} body={lost.body}>
            <Button
                variant="primary"
                title={target === "far" ? t.chat.target.far.more : t.error.retry}
                onPress={() => void room?.retry()}
            />
            {showNewest}
        </Notice>
    ) : (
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
            <SearchBar
                placeholder={t.search.inChat}
                test="search-chat"
                onType={search.setTyped}
                onOpen={setSearching}
            />
            <Conversation
                onFieldGrew={onFieldGrew}
                notice={copied ?? missing}
                noticeIcon={copied ? "link" : undefined}
                above={huddles ? <LiveBar channelId={id} userId={userId} /> : null}
                hidden={search.typed !== ""}
                // The keyboard belongs to the search. What is being written or changed stays.
                fieldHidden={searching || search.typed !== ""}
                field={
                    unlisted && archived ? (
                        <ReadOnly chat={unlisted} />
                    ) : // A message that is being changed can still be saved.
                    data && partner?.blocked && !editing ? (
                        <BlockedBar person={partner} />
                    ) : data ? (
                        <MessageField
                            data={data}
                            channelId={id}
                            draftKey={id}
                            messages={messages}
                            placeholder={t.chat.write}
                            onSend={send}
                            editing={editing}
                            onSave={save}
                            onStopEditing={stopEditing}
                        />
                    ) : null
                }
            >
                {(bottom) =>
                    items.length && !away ? (
                        <>
                            <FlatList
                                key={at ?? "newest"}
                                ref={list}
                                // Not at the wrong place first.
                                style={{ opacity: moving ? 0 : 1 }}
                                onScrollToIndexFailed={place.failed}
                                onContentSizeChange={(_, height) => drawn(height)}
                                onStartReached={
                                    !moving && newer === "more"
                                        ? () => void room?.loadNewer()
                                        : undefined
                                }
                                onStartReachedThreshold={1}
                                inverted
                                data={items}
                                keyExtractor={keyOf}
                                renderItem={renderItem}
                                initialNumToRender={15}
                                // Four screens each way: pictures further off give their memory back.
                                windowSize={9}
                                onEndReached={() => void room?.loadOlder()}
                                onEndReachedThreshold={1.5}
                                onViewableItemsChanged={onViewable}
                                viewabilityConfig={VIEWABILITY}
                                maintainVisibleContentPosition={follows ? KEEP_PLACE : KEEP_INSIDE}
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
                                    ) : hiddenAfter ? (
                                        <ThemedText
                                            variant="footnote"
                                            style={{ padding: spacing.md, textAlign: "center" }}
                                        >
                                            {format(t.chatPage.hidden, { days: hiddenAfter })}
                                        </ThemedText>
                                    ) : undefined
                                }
                            />
                            {newer === "end" ? null : (
                                <ToNewest bottom={bottom} onPress={() => setAt(undefined)} />
                            )}
                        </>
                    ) : (
                        <View style={{ flex: 1, paddingBottom: bottom }}>
                            {failed || target === "far" || target === "failed" ? (
                                failure
                            ) : ready ? (
                                <Start name={name} chat={chat} />
                            ) : (
                                <ChatSkeleton />
                            )}
                        </View>
                    )
                }
            </Conversation>
            {search.typed ? (
                <SearchResults
                    search={search}
                    chats={chat ? [chat] : NO_CHATS}
                    userId={userId}
                    times={times}
                    now={now}
                />
            ) : null}
            {menu}
        </>
    );
}

/** Over the messages, while newer ones are not loaded. */
function ToNewest({ bottom, onPress }: { bottom: number; onPress: () => void }) {
    const t = useMessages();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.chat.target.newest}
            onPress={onPress}
            style={({ pressed }) => ({
                position: "absolute",
                end: spacing.md,
                bottom: bottom + spacing.xs,
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                borderRadius: MIN_TOUCH / 2,
                borderCurve: "continuous",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: pressed ? colors.fill2 : colors.raised,
            })}
        >
            <SymbolView name="arrow.down" tintColor={colors.accentText} size={20} />
        </Pressable>
    );
}

/** The room a bar needs with the headset next to the search. */
const TWO_BUTTONS = 232;

/** In the bar, which has a fixed height. */
const BAR_PICTURE = 30;

/** What stands in for the chat where it has no picture. */
const kindOf = (chat: { kind: number } | null | undefined) =>
    chat?.kind === ChatKind.direct
        ? "person"
        : chat?.kind === ChatKind.project
          ? "project"
          : "group";

/** A chat in which nothing was written yet. */
function Start({ name, chat }: { name: string; chat: Chat | null | undefined }) {
    const t = useMessages();
    const direct = chat?.kind === ChatKind.direct;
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
            {/* In a view of its own: a face stands at the start of what it is in. */}
            <View>
                {direct ? (
                    <Face alone name={name} size={84} {...chatPicture(chat)} />
                ) : (
                    <Avatar name={name} kind={kindOf(chat)} size={84} {...chatPicture(chat)} />
                )}
            </View>
            <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                {format(direct ? t.chat.emptyDirect : t.chat.emptyGroup, { name })}
            </ThemedText>
        </View>
    );
}
