import { useEffect, useMemo, useRef } from "react";
import { ActivityIndicator, FlatList, StyleSheet, View } from "react-native";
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
import { type Hit, MOST_HITS, type SearchState } from "@shared/search";

import { HitRow } from "./hit-row";
import type { useSearch } from "./use-search";

type Row = { key: string; hit: Hit };

const keyOf = (row: Row) => row.key;

/** What one line says about a search that did not reach everything, or null. */
export function searchNotice(
    t: ReturnType<typeof useMessages>,
    {
        broken,
        offline,
        server,
    }: { broken: boolean; offline: boolean; server: SearchState["server"] }
) {
    if (broken) return { icon: "exclamationmark.circle" as const, text: t.search.broken };
    if (offline) return { icon: "wifi.slash" as const, text: t.search.offline };
    if (server === "failed") {
        return { icon: "exclamationmark.circle" as const, text: t.search.failed };
    }
    if (server === "short") {
        return { icon: "exclamationmark.circle" as const, text: t.search.short };
    }
    if (server === "partly") return { icon: "clock" as const, text: t.search.partly };
    return null;
}

/** The line above what was found, with another try where one can help. */
export function SearchNotice({
    notice,
    onAgain,
}: {
    notice: ReturnType<typeof searchNotice>;
    /** Null where another try would change nothing. */
    onAgain: (() => void) | null;
}) {
    const t = useMessages();
    if (!notice) return null;
    return (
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
            <Pill {...notice} />
            {onAgain ? (
                <Button
                    variant="link"
                    // In line with the edge of the rows.
                    style={{ marginStart: -spacing.sm }}
                    title={t.error.retry}
                    onPress={onAgain}
                />
            ) : null}
        </View>
    );
}

/** Below the messages that were found: that these are the first, or a way to the older ones. */
export function OlderMessages({
    search: { state, search, offline },
    times,
    now,
}: {
    search: ReturnType<typeof useSearch>;
    times: Times;
    now: number;
}) {
    const t = useMessages();
    const { hits, more, older, back, server } = state;
    if (hits.length && (more || hits.length >= MOST_HITS)) {
        return (
            <ThemedText variant="footnote" style={{ textAlign: "center" }}>
                {format(t.search.first, { count: hits.length })}
            </ThemedText>
        );
    }
    if (older === "end") return null;
    return (
        <>
            {back === null ? null : (
                <ThemedText variant="footnote">
                    {format(t.search.back, { day: times.day(back, now) })}
                </ThemedText>
            )}
            {older === "failed" ? (
                <ThemedText variant="footnote">{t.chat.olderFailed}</ThemedText>
            ) : null}
            {offline || server === "offline" ? null : (
                <Button
                    title={older === "failed" ? t.error.retry : t.search.older}
                    busy={older === "loading"}
                    onPress={() => void search?.searchOlder()}
                />
            )}
        </>
    );
}

/** What was found in one chat, over its messages. */
export function SearchResults({
    search,
    chats,
    userId,
    times,
    now,
}: {
    search: ReturnType<typeof useSearch>;
    chats: Chat[];
    userId: string;
    times: Times;
    now: number;
}) {
    const t = useMessages();
    const { typed, state, offline } = search;
    const { hits, read, broken, server, older, back } = state;

    const byId = useMemo(() => new Map(chats.map((chat) => [chat.id, chat])), [chats]);
    const rows = useMemo(() => hits.map((hit): Row => ({ key: hit.key, hit })), [hits]);

    // What is typed is asked a moment later, and the screen is drawn before that.
    const current = state.query === typed;
    const settled = current && read && server !== "asking";
    const count = hits.length;
    const none = broken ? t.search.broken : format(t.search.none, { query: typed });
    const searchedTo =
        older === "end" || back === null
            ? ""
            : format(t.search.back, { day: times.day(back, now) });
    // With how far back it went: older messages may have been searched and none of them fit.
    const outcome = [count ? format(t.search.found, { count }) : none, searchedTo]
        .filter(Boolean)
        .join(". ");
    useOutcome(settled, older === "loading", outcome);

    const renderItem = ({ item }: { item: Row }) => (
        <HitRow
            hit={item.hit}
            chat={byId.get(item.hit.channelId) ?? null}
            inChat
            userId={userId}
            times={times}
            now={now}
        />
    );

    // Not `automaticallyAdjustKeyboardInsets`: with each change of the keyboard it scrolls to where
    // the list would begin without the bar over it, and the first results are behind the field.
    const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
    const insets = useSafeAreaInsets();
    const bottom = Math.max(keyboard, insets.bottom);

    const onlyHere = offline || server === "offline";
    const notice = current ? searchNotice(t, { broken, offline: onlyHere, server }) : null;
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
                contentInset={{ bottom }}
                scrollIndicatorInsets={{ bottom }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                ListHeaderComponent={
                    <SearchNotice
                        notice={notice}
                        onAgain={again ? () => search.search?.again() : null}
                    />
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
                        {settled ? (
                            <OlderMessages search={search} times={times} now={now} />
                        ) : null}
                    </View>
                }
            />
        </View>
    );
}

/** Says to a screen reader what came of a search, once it is all there. */
export function useOutcome(settled: boolean, loading: boolean, outcome: string): void {
    const said = useRef("");
    useEffect(() => {
        if (!settled) said.current = "";
        else if (!loading && said.current !== outcome) {
            said.current = outcome;
            announce(outcome);
        }
    }, [settled, loading, outcome]);
}
