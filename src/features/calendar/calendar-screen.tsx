/** Today and the days after it, from the person's Google calendars. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { placeOf, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { retryData } from "@/features/data/data";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useOffline } from "@/features/tasks/use-tasks";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { openWebsite } from "@/platform/browser";
import { log } from "@/platform/log";
import { colors, spacing } from "@/theme";
import { byDays, type CalendarEvent, type CalendarProblem, DAYS, dayOf } from "@shared/calendar";
import { format } from "@shared/format";

import { EventRow } from "./event-row";
import { useCalendar, useNow } from "./use-calendar";
import { useCalendarWords } from "./words";

/** The web app's page where Google is connected. */
const CONNECT = "/workspace/integrations";

/** Connecting Google is done on the web. */
export const connect = () =>
    void openWebsite(CONNECT).catch((error: unknown) =>
        log.warn("link.open_failed", { name: (error as Error).name })
    );

type Line =
    | { key: string; heading: string }
    | { key: string; nothing: true }
    | ({ key: string; event: CalendarEvent; day: string } & Place);

export function CalendarScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const router = useRouter();
    const words = useCalendarWords();
    const times = useTimes();
    const now = useNow();
    const offline = useOffline();
    const { calendar, copy, problem, loading } = useCalendar();
    const [pulled, setPulled] = useState(false);
    const today = dayOf(now);

    const ready = !!copy || !loading;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const lines = useMemo((): Line[] => {
        if (!copy?.events.length) return [];
        return byDays(copy.events, today).flatMap(({ day, events }): Line[] => [
            { key: day, heading: words.day(day, today) },
            ...(events.length
                ? events.map((event, at) => ({
                      key: `${day} ${event.key}`,
                      event,
                      day,
                      ...placeOf(at, events.length),
                  }))
                : [{ key: `${day} nothing`, nothing: true as const }]),
        ]);
    }, [copy, today, words]);

    const refresh = async () => {
        setPulled(true);
        await (calendar ? calendar.refresh() : retryData());
        setPulled(false);
    };
    const open = (key: string) => router.push({ pathname: "/event", params: { id: key } });

    return (
        <>
            <Stack.Screen options={{ title: t.calendar.title }} />
            <FlatList
                data={lines}
                keyExtractor={(line) => line.key}
                renderItem={({ item }) =>
                    "heading" in item ? (
                        <Heading text={item.heading} count="" />
                    ) : "nothing" in item ? (
                        <ThemedText variant="secondary" style={{ paddingHorizontal: spacing.md }}>
                            {t.calendar.nothingToday}
                        </ThemedText>
                    ) : (
                        <View style={{ marginHorizontal: spacing.md }}>
                            <EventRow
                                event={item.event}
                                day={item.day}
                                now={now}
                                onOpen={open}
                                first={item.first}
                                last={item.last}
                            />
                        </View>
                    )
                }
                contentInsetAdjustmentBehavior="automatic"
                style={{ backgroundColor: colors.grouped }}
                contentContainerStyle={{ paddingBottom: spacing.lg }}
                refreshControl={
                    <RefreshControl refreshing={pulled} onRefresh={() => void refresh()} />
                }
                ListHeaderComponent={
                    copy ? (
                        <State
                            problem={offline ? "offline" : problem}
                            partial={copy.partial}
                            ended={copy.reconnect}
                            asOf={times.moment(copy.at, now)}
                        />
                    ) : undefined
                }
                ListEmptyComponent={
                    <EmptyPlace>
                        {copy ? (
                            <Message icon="calendar" title={t.calendar.empty} />
                        ) : loading && !problem ? (
                            <TaskSkeleton rows={4} screen />
                        ) : (
                            <NoCalendar
                                problem={offline ? "offline" : (problem ?? "failed")}
                                onRetry={() => void refresh()}
                            />
                        )}
                    </EmptyPlace>
                }
                ListFooterComponent={
                    lines.length ? (
                        <ThemedText
                            variant="caption"
                            style={{ textAlign: "center", paddingTop: spacing.md }}
                        >
                            {format(t.calendar.range, { count: DAYS })}
                        </ThemedText>
                    ) : undefined
                }
            />
        </>
    );
}

/** What keeps the list from being all of it, or new. */
function State({
    problem,
    partial,
    ended,
    asOf,
}: {
    problem: CalendarProblem | null;
    partial: boolean;
    /** One of the accounts needs to be connected again. */
    ended: boolean;
    asOf: string;
}) {
    const t = useMessages();
    if (!problem && !partial && !ended) return null;
    return (
        <View
            style={{
                alignItems: "flex-start",
                gap: spacing.xs,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
            }}
        >
            <Pill
                grouped
                icon={problem === "offline" ? "wifi.slash" : "exclamationmark.circle"}
                text={
                    problem === "offline"
                        ? format(t.calendar.offline, { time: asOf })
                        : problem === "reconnect"
                          ? format(t.calendar.reconnect.line, { time: asOf })
                          : problem
                            ? format(t.calendar.stale, { time: asOf })
                            : ended
                              ? t.calendar.reconnect.one
                              : t.calendar.partial
                }
            />
            {problem === "reconnect" || (ended && !problem) ? (
                <Button title={t.calendar.openWeb} variant="link" onPress={connect} />
            ) : null}
        </View>
    );
}

/** There is nothing of the calendar on the device: why, and what helps. */
function NoCalendar({ problem, onRetry }: { problem: CalendarProblem; onRetry: () => void }) {
    const t = useMessages();
    if (problem === "not-connected" || problem === "reconnect") {
        const say = problem === "reconnect" ? t.calendar.reconnect : t.calendar.notConnected;
        return (
            <Message icon="calendar.badge.exclamationmark" title={say.title} body={say.body}>
                <Button title={t.calendar.openWeb} variant="primary" onPress={connect} />
            </Message>
        );
    }
    const say = problem === "offline" ? t.calendar.offlineEmpty : t.calendar.failed;
    return (
        <Message
            icon={problem === "offline" ? "wifi.slash" : "exclamationmark.circle"}
            title={say.title}
            body={say.body}
        >
            <Button title={t.error.retry} onPress={onRetry} />
        </Message>
    );
}
