/** What waits for the person, and what happened: from the device's copy at once, also offline. */
import { useFocusEffect, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, type ScrollViewProps, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Button } from "@/components/button";
import { Chips } from "@/components/chips";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { MovingList, rowLeaves } from "@/components/moving-list";
import { offerUndo, UndoBar } from "@/components/undo";
import { useChoice } from "@/features/choices/choices";
import { retryData } from "@/features/data/data";
import { openTarget } from "@/features/links/open-target";
import { openPeek, type Peek, peekOf } from "@/features/peek/peek";
import { useSessionState } from "@/features/session/session";
import { Chip } from "@/features/tasks/filter";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { haptics } from "@/platform/haptics";
import { noticeMs } from "@/platform/screen-reader";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { TeamName } from "@/features/teams/team-name";
import type { InboxKind } from "@shared/choices";
import { format } from "@shared/format";
import { type Activity, type ActivityKind, kindOf, type Request } from "@shared/inbox";
import { activityRow, spoken, type Target } from "@shared/inbox-row";

import { ActivityCard } from "./activity-card";
import { InboxSkeleton } from "./inbox-skeleton";
import { KIND_ICONS, KindButton } from "./kinds";
import { RequestCard } from "./request-card";
import { useChatNames, useInbox, useNotKept, useRequestActions } from "./use-inbox";

type Row =
    | { key: string; heading: string; count: number }
    | { key: string; request: Request }
    | { key: string; activity: Activity; first: boolean; last: boolean }
    /** Under the requests: the chosen kind, or what is unread of it, has no row. */
    | { key: string; none: true };

const keyOf = (row: Row) => row.key;
const ofKindIs = (kind: ActivityKind) => (entry: Activity["entry"]) => kindOf(entry) === kind;

/** A little longer than "Undo" stays, so a tap at its end still finds nothing sent. */
const SEND_AFTER_UNDO_MS = 500;

/** Below a focused field, for the button that sends what is in it. */
const BELOW_FIELD = MIN_TOUCH + spacing.lg;

// Not `automaticallyAdjustKeyboardInsets`: with each change of the keyboard it scrolls to where
// the list would begin without the bar over it.
const scrollWithKeyboard = (props: ScrollViewProps) => (
    <KeyboardAwareScrollView {...props} bottomOffset={BELOW_FIELD} />
);

export function InboxScreen({
    onReady,
    header,
}: {
    onReady?: () => void;
    /** Above the list, such as the choice of what the Inbox shows. */
    header?: ReactNode;
}) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const names = useChatNames(userId);
    const { inbox, state, failed } = useInbox();
    const [pulled, setPulled] = useState(false);
    const [filter, setFilter] = useChoice("inboxFilter");
    /** Opened while only the unread are shown: they stay until the filter is touched again. */
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    const show = (next: "all" | "unread") => {
        setOpened(new Set());
        setFilter(next);
    };
    const [kind, setKind] = useChoice("inboxKind");
    const narrow = (next: InboxKind) => {
        setOpened(new Set());
        setKind(next);
    };
    const ready = state?.status === "ready";

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    // New questions are asked for while this is open. What was answered goes when it is left.
    useFocusEffect(
        useCallback(() => {
            const stop = inbox?.watch();
            return () => {
                stop?.();
                inbox?.tidy();
            };
        }, [inbox])
    );

    const notKept = useNotKept();
    const actions = useRequestActions(inbox);
    const done = useCallback(
        (key: string) => {
            if (!inbox) return;
            const entry = inbox.get().activities.find((one) => one.entry.key === key)?.entry;
            // Out of the list where only what is new is shown.
            rowLeaves();
            void inbox.mark(key, true).then(() => {
                if (!entry) return;
                offerUndo(t.inbox.marked, () => {
                    rowLeaves();
                    void inbox.takeBack(entry).catch(notKept);
                });
            }, notKept);
        },
        [inbox, notKept, t]
    );
    const unread = useCallback(
        (key: string) => {
            // No longer kept in sight as an opened one: it is new, and "Done" takes it out again.
            setOpened((before) => {
                const left = new Set(before);
                return left.delete(key) ? left : before;
            });
            inbox?.mark(key, false).catch(notKept);
        },
        [inbox, notKept]
    );
    const markAll = useCallback(() => {
        if (!inbox) return;
        haptics.selection();
        rowLeaves();
        setOpened(new Set());
        const only = kind === "all" ? undefined : ofKindIs(kind);
        void inbox.markAll(noticeMs() + SEND_AFTER_UNDO_MS, only).then((marked) => {
            if (!marked) return;
            offerUndo(format(t.inbox.markedAll, { count: marked.count }), () => {
                rowLeaves();
                void marked.undo().catch(notKept);
            });
        }, notKept);
    }, [inbox, notKept, t, kind]);
    /** Opening it is seeing it. */
    const open = useCallback(
        (key: string, target: Target | null) => {
            if (filter === "unread") setOpened((before) => new Set(before).add(key));
            inbox?.mark(key, true).catch(notKept);
            if (target) openTarget(target);
        },
        [inbox, notKept, filter]
    );

    const router = useRouter();
    const peek = useCallback(
        (key: string, looked: Peek, target: Target) =>
            openPeek(router, { peek: looked, open: () => open(key, target) }),
        [router, open]
    );
    // The newest row whose words are on the device without a server, for the simulator check.
    const first = state?.activities
        .map(({ entry }) => ({
            key: entry.key,
            row: activityRow(entry, t.inbox.words, t.chats.row, names, userId),
        }))
        .find(({ row }) => {
            const kind = peekOf(row.target, [])?.peek.kind;
            return kind === "chat" || kind === "thread";
        });
    useTestPress(
        "inbox-peek",
        first
            ? () => {
                  const words = [spoken(first.row.sentence), first.row.text ?? ""];
                  peek(first.key, peekOf(first.row.target, words)!.peek, first.row.target!);
              }
            : null
    );

    // For the pictures: what is left with only the unread, and after "Mark all".
    useTestPress("inbox-unread", state?.activities.length ? () => show("unread") : null);
    useTestPress("inbox-mark-all", state?.unread ? markAll : null);
    // A kind with rows in the invented inbox, and one with none.
    const hasRows = !!state?.activities.length;
    useTestPress("inbox-kind-mention", hasRows ? () => narrow("mention") : null);
    useTestPress("inbox-kind-reaction", hasRows ? () => narrow("reaction") : null);

    // The first read row that a swipe opens on "Unread" alone, for the simulator check.
    const firstRead = TEST_PRESSES
        ? state?.activities.find(
              ({ entry, read }) => read && !(entry.kind === "feed" && entry.message)
          )?.entry.key
        : undefined;

    const remind = useCallback(
        (messageId: string) => router.push(`/remind?messageId=${messageId}`),
        [router]
    );

    const pull = async () => {
        setPulled(true);
        setOpened(new Set());
        inbox?.tidy();
        await inbox?.refresh();
        setPulled(false);
    };
    const retry = () => (inbox ? void inbox.retry() : retryData());

    const rows = useMemo((): Row[] => {
        if (!state || state.status !== "ready") return [];
        const { requests, open: toAnswer, unread } = state;
        // A request waits for an answer, so it is among what is unread, and no kind hides it.
        const ofKind =
            kind === "all"
                ? state.activities
                : state.activities.filter((one) => kindOf(one.entry) === kind);
        const activities =
            filter === "all"
                ? ofKind
                : ofKind.filter((one) => !one.read || opened.has(one.entry.key));
        const count = kind === "all" ? unread : ofKind.filter((one) => !one.read).length;
        return [
            ...(requests.length
                ? [{ key: "requests", heading: t.inbox.requests, count: toAnswer }]
                : []),
            ...requests.map((request) => ({ key: request.entry.key, request })),
            ...(activities.length
                ? [{ key: "activities", heading: t.inbox.activities, count }]
                : []),
            // With no request there is no row at all, and the list itself says it.
            ...(kind !== "all" && requests.length && !activities.length
                ? [{ key: "none", none: true as const }]
                : []),
            ...activities.map((activity, index) => ({
                key: activity.entry.key,
                activity,
                first: index === 0,
                last: index === activities.length - 1,
            })),
        ];
    }, [state, t, filter, opened, kind]);

    const nothingShown =
        kind !== "all" && !state?.activities.some((one) => kindOf(one.entry) === kind) ? (
            <Message icon={KIND_ICONS[kind]} title={t.inbox.kinds.none[kind]}>
                <Button
                    variant="link"
                    title={t.inbox.kinds.showAll}
                    onPress={() => narrow("all")}
                />
            </Message>
        ) : (
            // With a kind on, not "everything here": others may still wait behind it.
            <Message
                icon={kind === "all" ? "checkmark.circle" : KIND_ICONS[kind]}
                title={kind === "all" ? t.inbox.nothingUnread.title : t.inbox.kinds[kind]}
                body={kind === "all" ? t.inbox.nothingUnread.body : t.inbox.nothingUnread.title}
            >
                <Button
                    variant="link"
                    title={t.inbox.nothingUnread.showAll}
                    onPress={() => show("all")}
                />
            </Message>
        );

    const offline = state?.offline ?? false;
    return (
        <>
            <MovingList
                data={rows}
                keyExtractor={keyOf}
                renderItem={({ item }) =>
                    "none" in item ? (
                        nothingShown
                    ) : "heading" in item ? (
                        <Heading
                            text={item.heading}
                            count={item.count}
                            action={
                                item.key === "activities" && item.count ? (
                                    <Button
                                        small
                                        variant="link"
                                        title={
                                            kind === "all"
                                                ? t.inbox.markAll
                                                : format(t.inbox.kinds.markShown, {
                                                      count: item.count,
                                                  })
                                        }
                                        onPress={markAll}
                                    />
                                ) : undefined
                            }
                        />
                    ) : "request" in item ? (
                        <RequestCard
                            request={item.request}
                            userId={userId}
                            names={names}
                            times={times}
                            now={now}
                            draft={state?.drafts[item.key] ?? ""}
                            offline={offline}
                            actions={actions}
                        />
                    ) : (
                        <ActivityCard
                            activity={item.activity}
                            first={item.first}
                            last={item.last}
                            userId={userId}
                            names={names}
                            times={times}
                            now={now}
                            onOpen={open}
                            onDone={done}
                            onUnread={unread}
                            onPeek={peek}
                            onRemind={remind}
                            testPress={
                                item.first
                                    ? "inbox-swipe"
                                    : item.key === firstRead
                                      ? "inbox-swipe-read"
                                      : undefined
                            }
                        />
                    )
                }
                renderScrollComponent={scrollWithKeyboard}
                contentInsetAdjustmentBehavior="automatic"
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                style={[{ backgroundColor: colors.grouped }, unmirrored]}
                contentContainerStyle={[{ paddingBottom: spacing.lg }, rightToLeftContent]}
                refreshControl={
                    <RefreshControl refreshing={pulled} onRefresh={() => void pull()} />
                }
                ListHeaderComponent={
                    <>
                        <TeamName />
                        {header}
                        {ready && (state.requests.length || state.activities.length) ? (
                            <Chips
                                value={filter}
                                onChange={show}
                                options={[
                                    { value: "all", label: t.inbox.filters.all },
                                    { value: "unread", label: t.inbox.filters.unread },
                                ]}
                            >
                                <KindButton value={kind} onChange={narrow} />
                                {kind === "all" ? null : (
                                    <Chip
                                        name={t.inbox.kinds[kind]}
                                        back={t.inbox.kinds.showAll}
                                        tint={{
                                            ground: colors.accentSubtle,
                                            words: colors.accentText,
                                        }}
                                        onClear={() => narrow("all")}
                                    />
                                )}
                            </Chips>
                        ) : null}
                        {ready && offline && state.asOf ? (
                            <View
                                style={{
                                    flexDirection: "row",
                                    paddingHorizontal: spacing.md,
                                    paddingVertical: spacing.xs,
                                }}
                            >
                                <Pill
                                    grouped
                                    icon="wifi.slash"
                                    text={format(t.inbox.offline, {
                                        time: times.moment(state.asOf, now),
                                    })}
                                />
                            </View>
                        ) : null}
                    </>
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {ready &&
                        (filter === "unread" || kind !== "all") &&
                        state.activities.length ? (
                            nothingShown
                        ) : ready ? (
                            <Message
                                icon="tray"
                                title={t.inbox.empty.title}
                                body={t.inbox.empty.body}
                            />
                        ) : failed ? (
                            <Message
                                icon="exclamationmark.circle"
                                title={t.inbox.failed.title}
                                body={t.inbox.failed.body}
                            >
                                <Button title={t.error.retry} onPress={retry} />
                            </Message>
                        ) : (
                            <InboxSkeleton />
                        )}
                    </EmptyPlace>
                }
            />
            <UndoBar />
        </>
    );
}
