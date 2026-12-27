/**
 * What is left of today's events, above the to-dos, and the way to the other days. It takes little
 * room: the to-dos are what the screen is for.
 */
import { useRouter } from "expo-router";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { useOffline } from "@/features/tasks/use-tasks";
import { useCalendarHintClosed } from "@/platform/closed-hint";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { colors, MIN_TOUCH, spacing, useLargeText } from "@/theme";
import { byDays, type CalendarEvent, dayOf, timeOf } from "@shared/calendar";
import { format } from "@shared/format";

import { connect } from "./calendar-screen";
import { EventRow } from "./event-row";
import { useCalendar, useNow } from "./use-calendar";

/** As many events as stand above the to-dos, at most. */
const SHOWN = 3;

/** Reads the calendar again, for a pull on the screen that shows it. */
export function useCalendarRefresh(): () => void {
    const data = useDataState();
    return () => {
        if (data.status === "ready") void data.data.calendar?.refresh();
    };
}

const declined = (event: CalendarEvent) =>
    event.people.some((one) => one.me && one.answer === "no");

/** Timed ones first, in their order: a whole day has no moment to be late for. */
const forNow = (events: CalendarEvent[], now: number) =>
    events
        .filter((event) => timeOf(event, now) !== "past" && !declined(event))
        .sort((a, b) => Number(a.allDay) - Number(b.allDay));

/** For a person with no Google calendar here: one quiet row, until they close it. */
function ConnectRow() {
    const t = useMessages();
    const [closed, close] = useCalendarHintClosed();
    if (closed) return null;
    return (
        <View style={{ paddingTop: spacing.sm }}>
            <CardRow first last apart>
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <Press
                        accessibilityRole="button"
                        accessibilityLabel={t.calendar.connectRow}
                        onPress={connect}
                        style={{
                            flex: 1,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            minHeight: MIN_TOUCH,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <LineSymbol name="calendar" tintColor={colors.textSecondary} size={18} />
                        <ThemedText
                            variant="footnote"
                            style={{ flexShrink: 1, color: colors.textSecondary }}
                        >
                            {t.calendar.connectRow}
                        </ThemedText>
                    </Press>
                    <Press
                        accessibilityRole="button"
                        accessibilityLabel={t.calendar.hideRow}
                        onPress={close}
                        style={{
                            width: MIN_TOUCH,
                            minHeight: MIN_TOUCH,
                            alignItems: "center",
                            justifyContent: "center",
                        }}
                    >
                        <LineSymbol name="xmark" tintColor={colors.textTertiary} size={13} />
                    </Press>
                </View>
            </CardRow>
        </View>
    );
}

export function TodayCalendar() {
    const t = useMessages();
    const times = useTimes();
    const router = useRouter();
    const large = useLargeText();
    const offline = useOffline();
    const now = useNow();
    const { calendar, copy, problem } = useCalendar();
    if (!calendar) return null;
    // Never connected, or signed in with Google without giving its calendar.
    if (problem === "not-connected" || (problem === "reconnect" && !copy)) {
        return <ConnectRow />;
    }
    // Nothing was ever read: no empty place for what may not come.
    if (!copy) return null;

    const day = dayOf(now);
    const all = byDays(copy.events, day)[0]!.events;
    const left = forNow(all, now);
    const openAll = () => router.push("/calendar");
    const open = (key: string) => router.push({ pathname: "/event", params: { id: key } });
    // The copy says from when it is as soon as it may be behind, and what it could not read.
    const note =
        offline || problem
            ? format(t.calendar.asOf, { time: times.moment(copy.at, now) })
            : copy.reconnect
              ? t.calendar.reconnect.one
              : copy.partial
                ? t.calendar.partial
                : "";

    if (!left.length) {
        const none = all.length ? t.calendar.noMoreToday : t.calendar.nothingToday;
        // With a calendar unread the day is not known to be empty.
        const says = copy.partial ? note : [none, note].filter(Boolean).join(" · ");
        return (
            <View style={{ paddingTop: spacing.sm }}>
                <CardRow first last label={`${t.calendar.title}, ${says}`} onPress={openAll}>
                    <View
                        style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            // Lines that can wrap stand at the top of a taller row without this.
                            alignContent: "center",
                            columnGap: 10,
                            minHeight: MIN_TOUCH,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <LineSymbol name="calendar" tintColor={colors.accentText} size={18} />
                        <ThemedText variant="callout">{t.calendar.title}</ThemedText>
                        <View style={{ flexGrow: 1 }} />
                        <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                            {says}
                        </ThemedText>
                        <LineSymbol
                            name="chevron.forward"
                            tintColor={colors.textTertiary}
                            size={12}
                        />
                    </View>
                </CardRow>
            </View>
        );
    }

    // At a large text size one event fills what there is room for. Else "1 more" would take the
    // place of the event itself.
    const shown = large ? left.slice(0, 1) : left.length > SHOWN + 1 ? left.slice(0, SHOWN) : left;
    const more = left.length - shown.length;
    const rows = shown.length + (more ? 1 : 0);
    return (
        <View>
            <Heading
                text={t.calendar.title}
                count={note}
                action={
                    <Button small variant="link" title={t.calendar.allDays} onPress={openAll} />
                }
            />
            {shown.map((event, index) => (
                <EventRow
                    key={event.key}
                    event={event}
                    day={day}
                    now={now}
                    onOpen={open}
                    compact
                    {...placeOf(index, rows)}
                />
            ))}
            {more ? (
                <CardRow first={false} last onPress={openAll} style={{ paddingVertical: 11 }}>
                    <ThemedText style={{ color: colors.accentText }}>
                        {format(t.calendar.moreToday, { count: more })}
                    </ThemedText>
                </CardRow>
            ) : null}
        </View>
    );
}
