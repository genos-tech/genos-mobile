import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Platform, StyleSheet, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { announce } from "@/platform/screen-reader";
import { colors, spacing } from "@/theme";
import type { Chat } from "@shared/chats";
import { format } from "@shared/format";
import { findChats, type Hit, MOST_HITS } from "@shared/search";

import { HitRow } from "./hit-row";
import type { useSearch } from "./use-search";

/** The system's bar while its search field is open. */
const FIELD_BAR = 54;
/** More of them would push the messages off the screen. */
const FEW = 4;

type Row =
    | { key: string; heading: string }
    | { key: string; chat: Chat }
    | { key: string; all: number }
    | { key: string; hit: Hit };

const keyOf = (row: Row) => row.key;

/** What was found, over the screen that is searched. */
export function SearchResults({
    search: { typed, state, search, offline },
    chats,
    channelId,
    userId,
    times,
    now,
    renderChat,
}: {
    search: ReturnType<typeof useSearch>;
    chats: Chat[];
    /** The one chat that is searched. */
    channelId?: string;
    userId: string;
    times: Times;
    now: number;
    /** A chat whose name fits. Left out where only messages are searched. */
    renderChat?: (chat: Chat) => React.ReactElement;
}) {
    const t = useMessages();
    const [all, setAll] = useState("");
    const { hits, read, broken, server, more, older, back } = state;

    const named = useMemo(
        () => (renderChat ? findChats(chats, typed, userId, t.chats.row) : []),
        [renderChat, chats, typed, userId, t]
    );
    const byId = useMemo(() => new Map(chats.map((chat) => [chat.id, chat])), [chats]);
    const rows = useMemo((): Row[] => {
        const shown = all === typed ? named : named.slice(0, FEW);
        return [
            ...(named.length ? [{ key: "chats", heading: t.search.chats }] : []),
            ...shown.map((chat) => ({ key: `chat-${chat.id}`, chat })),
            ...(shown.length < named.length ? [{ key: "all", all: named.length }] : []),
            ...(renderChat && hits.length
                ? [{ key: "messages", heading: t.search.messages }]
                : []),
            ...hits.map((hit) => ({ key: hit.key, hit })),
        ];
    }, [named, all, typed, hits, renderChat, t]);

    // What is typed is asked a moment later, and the screen is drawn before that.
    const current = state.query === typed;
    const settled = current && read && server !== "asking";
    const count = named.length + hits.length;
    const none = broken ? t.search.broken : format(t.search.none, { query: typed });
    const searchedTo =
        older === "end" || back === null
            ? ""
            : format(t.search.back, { day: times.day(back, now) });
    // With how far back it went: older messages may have been searched and none of them fit.
    const outcome = [count ? format(t.search.found, { count }) : none, searchedTo]
        .filter(Boolean)
        .join(". ");
    const said = useRef("");
    useEffect(() => {
        if (!settled) said.current = "";
        else if (older !== "loading" && said.current !== outcome) {
            said.current = outcome;
            announce(outcome);
        }
    }, [settled, older, outcome]);

    const renderItem = ({ item }: { item: Row }) => {
        if ("heading" in item) {
            return (
                <ThemedText
                    variant="secondary"
                    accessibilityRole="header"
                    style={{
                        paddingHorizontal: spacing.md,
                        paddingTop: spacing.md,
                        paddingBottom: spacing.xs,
                        fontWeight: "600",
                    }}
                >
                    {item.heading}
                </ThemedText>
            );
        }
        if ("chat" in item) return renderChat!(item.chat);
        if ("all" in item) {
            return (
                <Button
                    variant="link"
                    title={format(t.search.showAll, { count: item.all })}
                    onPress={() => setAll(typed)}
                    style={{ alignSelf: "flex-start", marginStart: spacing.sm }}
                />
            );
        }
        return (
            <HitRow
                hit={item.hit}
                chat={byId.get(item.hit.channelId) ?? null}
                inChat={!!channelId}
                userId={userId}
                times={times}
                now={now}
            />
        );
    };

    // Not `automaticallyAdjustKeyboardInsets`: with each change of the keyboard it scrolls to where
    // the list would begin without the bar over it, and the first results are behind the field.
    const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
    const insets = useSafeAreaInsets();
    // Not left to the system: under a large title it sometimes keeps the title's room, now empty.
    // Only the list of chats lies under its bar: that of a chat is solid, and this begins below it.
    const top = Platform.OS === "ios" && !channelId ? insets.top + FIELD_BAR : 0;
    const bottom = Math.max(keyboard, insets.bottom);

    const onlyHere = offline || server === "offline";
    const state_ = !current
        ? null
        : broken
          ? { icon: "exclamationmark.circle" as const, text: t.search.broken }
          : onlyHere
            ? { icon: "wifi.slash" as const, text: t.search.offline }
            : server === "failed"
              ? { icon: "exclamationmark.circle" as const, text: t.search.failed }
              : server === "short"
                ? { icon: "exclamationmark.circle" as const, text: t.search.short }
                : server === "partly"
                  ? { icon: "clock" as const, text: t.search.partly }
                  : null;
    const again = broken || (!onlyHere && (server === "failed" || server === "short"));
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
            <FlatList
                testID="search-results"
                data={rows}
                keyExtractor={keyOf}
                renderItem={renderItem}
                contentInsetAdjustmentBehavior="never"
                automaticallyAdjustsScrollIndicatorInsets={false}
                contentContainerStyle={{ paddingTop: top }}
                contentInset={{ bottom }}
                scrollIndicatorInsets={{ top, bottom }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                ListHeaderComponent={
                    state_ ? (
                        <View
                            style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                alignItems: "center",
                                columnGap: spacing.sm,
                                paddingHorizontal: spacing.md,
                                paddingTop: spacing.sm,
                            }}
                        >
                            <Pill {...state_} />
                            {again ? (
                                <Button
                                    variant="link"
                                    // In line with the edge of the rows.
                                    style={{ marginStart: -spacing.sm }}
                                    title={t.error.retry}
                                    onPress={() => search?.again()}
                                />
                            ) : null}
                        </View>
                    ) : undefined
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {!settled ? (
                            <ListSkeleton />
                        ) : broken ? undefined : (
                            <Message icon="magnifyingglass" title={none} />
                        )}
                    </EmptyPlace>
                }
                ListFooterComponent={
                    <View style={{ alignItems: "center", gap: spacing.sm, padding: spacing.md }}>
                        {rows.length && !settled ? (
                            <ActivityIndicator accessibilityLabel={t.loading} />
                        ) : null}
                        {settled && hits.length && (more || hits.length >= MOST_HITS) ? (
                            <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                                {format(t.search.first, { count: hits.length })}
                            </ThemedText>
                        ) : settled && older !== "end" ? (
                            <>
                                {searchedTo ? (
                                    <ThemedText variant="footnote">{searchedTo}</ThemedText>
                                ) : null}
                                {older === "failed" ? (
                                    <ThemedText variant="footnote">
                                        {t.chat.olderFailed}
                                    </ThemedText>
                                ) : null}
                                {onlyHere ? null : (
                                    <Button
                                        title={older === "failed" ? t.error.retry : t.search.older}
                                        busy={older === "loading"}
                                        onPress={() => void search?.searchOlder()}
                                    />
                                )}
                            </>
                        ) : null}
                    </View>
                }
            />
        </View>
    );
}
