/** What waits for the person, and what happened: from the device's copy at once, also offline. */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { retryData } from "@/features/data/data";
import { openTarget } from "@/features/links/open-target";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { haptics } from "@/platform/haptics";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import type { Activity, Request } from "@shared/inbox";
import type { Target } from "@shared/inbox-row";

import { ActivityCard } from "./activity-card";
import { InboxSkeleton } from "./inbox-skeleton";
import { RequestCard, type RequestActions } from "./request-card";
import { useChatNames, useInbox } from "./use-inbox";

type Row =
    | { key: string; heading: string; count: number }
    | { key: string; request: Request }
    | { key: string; activity: Activity; first: boolean; last: boolean };

const keyOf = (row: Row) => row.key;

export function InboxScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const names = useChatNames(userId);
    const { inbox, state, failed } = useInbox();
    const [pulled, setPulled] = useState(false);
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

    /** The device could not keep it, so nothing was done. */
    const { title, body } = t.inbox.notKept;
    const notKept = useCallback(() => Alert.alert(title, body), [title, body]);

    const actions = useMemo<RequestActions>(
        () => ({
            open: openTarget,
            answer: (key, answer) => {
                haptics.selection();
                inbox?.answer(key, answer).catch(notKept);
            },
            decide: (key, verdict) => {
                haptics.selection();
                inbox?.decide(key, verdict).catch(notKept);
            },
            type: (key, text) => void inbox?.saveDraft(key, text),
        }),
        [inbox, notKept]
    );
    const done = useCallback(
        (key: string) => {
            haptics.selection();
            inbox?.mark(key, true).catch(notKept);
        },
        [inbox, notKept]
    );
    /** Opening it is seeing it. */
    const open = useCallback(
        (key: string, target: Target | null) => {
            inbox?.mark(key, true).catch(notKept);
            if (target) openTarget(target);
        },
        [inbox, notKept]
    );

    const pull = async () => {
        setPulled(true);
        inbox?.tidy();
        await inbox?.refresh();
        setPulled(false);
    };
    const retry = () => (inbox ? void inbox.retry() : retryData());

    const rows = useMemo((): Row[] => {
        if (!state || state.status !== "ready") return [];
        const { requests, activities, open: toAnswer, unread } = state;
        return [
            ...(requests.length
                ? [{ key: "requests", heading: t.inbox.requests, count: toAnswer }]
                : []),
            ...requests.map((request) => ({ key: request.entry.key, request })),
            ...(activities.length
                ? [{ key: "activities", heading: t.inbox.activities, count: unread }]
                : []),
            ...activities.map((activity, index) => ({
                key: activity.entry.key,
                activity,
                first: index === 0,
                last: index === activities.length - 1,
            })),
        ];
    }, [state, t]);

    const offline = state?.offline ?? false;
    return (
        <FlatList
            data={rows}
            keyExtractor={keyOf}
            renderItem={({ item }) =>
                "heading" in item ? (
                    <Heading text={item.heading} count={item.count} />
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
                    />
                )
            }
            contentInsetAdjustmentBehavior="automatic"
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.lg }}
            refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} />}
            ListHeaderComponent={
                ready && offline && state.asOf ? (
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
                            text={format(t.inbox.offline, { time: times.moment(state.asOf, now) })}
                        />
                    </View>
                ) : undefined
            }
            ListEmptyComponent={
                ready ? (
                    <Message icon="tray" title={t.inbox.empty.title} body={t.inbox.empty.body} />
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
                )
            }
        />
    );
}

function Heading({ text, count }: { text: string; count: number }) {
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={count ? `${text}, ${count}` : text}
            style={{
                flexDirection: "row",
                alignItems: "baseline",
                gap: 7,
                paddingTop: 14,
                paddingHorizontal: spacing.md,
                paddingBottom: spacing.sm,
            }}
        >
            <ThemedText variant="title3">{text}</ThemedText>
            {count ? (
                <ThemedText
                    style={{
                        color: colors.textTertiary,
                        fontWeight: "500",
                        fontVariant: ["tabular-nums"],
                    }}
                >
                    {count}
                </ThemedText>
            ) : null}
        </View>
    );
}
