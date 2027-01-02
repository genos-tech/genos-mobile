/**
 * The next of today's meetings, as one line above the to-dos, with "Join" while it can be joined.
 * A tap opens the days. One line: the to-dos are what the screen is for.
 */
import { useRouter } from "expo-router";
import { View } from "react-native";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { CardRow } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { openAddress } from "@/features/links/open-address";
import { useOffline } from "@/features/tasks/use-tasks";
import { useCalendarHintClosed } from "@/platform/closed-hint";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { colors, MIN_TOUCH, spacing, useLargeText } from "@/theme";
import { byDays, type CalendarEvent, dayOf, timeOf } from "@shared/calendar";
import { format } from "@shared/format";

import { connect } from "./calendar-screen";
import { useCalendar, useNow } from "./use-calendar";
import { useCalendarWords } from "./words";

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

/** The one line: an icon, words, and what stands at its end. */
function DayLine({
    label,
    when,
    soon,
    title,
    note,
    more,
    join,
    onOpen,
}: {
    /** What a screen reader says for the whole line. */
    label: string;
    when?: string;
    /** It is on or about to start: its time stands out. */
    soon?: boolean;
    title: string;
    note: string;
    /** How many more meetings are left today. */
    more: number;
    join: string | null;
    onOpen: () => void;
}) {
    const t = useMessages();
    const large = useLargeText();
    return (
        <View style={{ paddingTop: spacing.sm }}>
            <CardRow
                first
                last
                label={label}
                onPress={onOpen}
                spoken={
                    join
                        ? {
                              accessibilityActions: [{ name: "join", label: t.calendar.join }],
                              onAccessibilityAction: () => openAddress(join),
                          }
                        : undefined
                }
            >
                <View
                    style={{
                        // At a large text size "+2" and Join go under the words, which keep the
                        // whole width.
                        flexDirection: large ? "column" : "row",
                        alignItems: large ? "stretch" : "center",
                        justifyContent: "center",
                        gap: 10,
                        minHeight: MIN_TOUCH,
                        paddingVertical: spacing.sm,
                    }}
                >
                    <View
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            flex: large ? undefined : 1,
                        }}
                    >
                        <LineSymbol name="calendar" tintColor={colors.accentText} size={18} />
                        <View style={{ flex: 1, gap: 2 }}>
                            <ThemedText variant="callout" numberOfLines={large ? 3 : 1}>
                                {when ? (
                                    <ThemedText
                                        variant="callout"
                                        style={{
                                            fontWeight: "600",
                                            fontVariant: ["tabular-nums"],
                                            color: soon ? colors.accentText : colors.text,
                                        }}
                                    >
                                        {when}
                                        {"  "}
                                    </ThemedText>
                                ) : null}
                                {title}
                            </ThemedText>
                            {note ? <ThemedText variant="footnote">{note}</ThemedText> : null}
                        </View>
                    </View>
                    {large && !more && !join ? null : (
                        <View
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 10,
                            }}
                        >
                            {more ? (
                                <ThemedText
                                    variant="footnote"
                                    style={{ fontVariant: ["tabular-nums"] }}
                                >
                                    +{more}
                                </ThemedText>
                            ) : null}
                            {join ? (
                                <Button
                                    title={t.calendar.join}
                                    accessibilityHint={format(t.calendar.joinHint, { title })}
                                    variant="primary"
                                    small
                                    onPress={() => openAddress(join)}
                                />
                            ) : (
                                <LineSymbol
                                    name="chevron.forward"
                                    tintColor={colors.textTertiary}
                                    size={12}
                                />
                            )}
                        </View>
                    )}
                </View>
            </CardRow>
        </View>
    );
}

export function TodayCalendar() {
    const t = useMessages();
    const times = useTimes();
    const words = useCalendarWords();
    const router = useRouter();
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

    const all = byDays(copy.events, dayOf(now))[0]!.events;
    const left = forNow(all, now);
    const openAll = () => router.push("/calendar");
    // The copy says from when it is as soon as it may be behind, and what it could not read.
    const note =
        offline || problem
            ? format(t.calendar.asOf, { time: times.moment(copy.at, now) })
            : copy.reconnect
              ? t.calendar.reconnect.one
              : copy.partial
                ? t.calendar.partial
                : "";

    const next = left[0];
    if (!next) {
        const none = all.length ? t.calendar.noMoreToday : t.calendar.nothingToday;
        // With a calendar unread the day is not known to be empty.
        const says = copy.partial ? note : [none, note].filter(Boolean).join(" · ");
        return (
            <DayLine
                label={`${t.calendar.title}, ${says}`}
                title={says}
                note=""
                more={0}
                join={null}
                onOpen={openAll}
            />
        );
    }

    const at = timeOf(next, now);
    const soon = words.soon(next, now);
    const when = soon || (next.allDay ? t.calendar.allDay : times.clock(next.start));
    const join = at === "now" || at === "soon" ? next.join : null;
    const title = words.title(next);
    const more = left.length - 1;
    return (
        <DayLine
            label={[
                t.calendar.title,
                when,
                title,
                more ? format(t.calendar.moreToday, { count: more }) : "",
                note,
            ]
                .filter(Boolean)
                .join(", ")}
            when={when}
            soon={!!soon}
            title={title}
            note={note}
            more={more}
            join={join}
            onOpen={openAll}
        />
    );
}
