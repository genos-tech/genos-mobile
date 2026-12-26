import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Button } from "@/components/button";
import { CardRow, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { openAddress } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { colors, spacing, useLargeText } from "@/theme";
import { type CalendarEvent, timeOf } from "@shared/calendar";
import { format } from "@shared/format";

import { useCalendarWords } from "./words";

/** As many names as a row shows; the rest are counted. */
const NAMES = 2;
const TIME_WIDTH = 66;

/** Who else is in it, in one short line. */
function withWhom(event: CalendarEvent): string {
    const others = event.people.filter((one) => !one.me);
    const names = others.slice(0, NAMES).map((one) => one.name.split("@")[0]);
    const rest = event.invited - (event.people.length - others.length) - names.length;
    return [names.join(", "), rest > 0 ? `+${rest}` : ""].filter(Boolean).join(" ");
}

export function EventRow({
    event,
    day,
    now,
    onOpen,
    first,
    last,
    compact,
}: Place & {
    event: CalendarEvent;
    /** The day this row stands under: an event of several days stands under each. */
    day: string;
    now: number;
    onOpen: (key: string) => void;
    /** Among other things on a screen: less of it, at a large text size above all. */
    compact?: boolean;
}) {
    const t = useMessages();
    const words = useCalendarWords();
    const large = useLargeText();
    const title = words.title(event);
    const [starts, ends] = words.column(event, day);
    const at = timeOf(event, now);
    const past = at === "past";
    const declined = event.people.some((one) => one.me && one.answer === "no");
    const soon = words.soon(event, now);
    // An address of a call is no name of a place.
    const where = /^https?:/i.test(event.place) ? "" : event.place;
    const rest = compact && large ? "" : where || withWhom(event);
    const detail = [soon, declined ? t.calendar.declined : "", rest].filter(Boolean).join(" · ");
    const join = event.join;
    const offer = join && !declined && (at === "now" || at === "soon");
    const quiet = past || declined;
    const label = [
        event.allDay ? starts : `${starts} – ${ends}`,
        title,
        detail,
        join ? t.calendar.video : "",
    ]
        .filter(Boolean)
        .join(", ");

    return (
        <CardRow
            first={first}
            last={last}
            label={label}
            onPress={() => onOpen(event.key)}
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
                    flexDirection: large ? "column" : "row",
                    alignItems: large ? "stretch" : "center",
                    gap: large ? spacing.xs : 10,
                    paddingVertical: 10,
                    minHeight: 56,
                }}
            >
                <View
                    style={{
                        width: large ? undefined : TIME_WIDTH,
                        flexDirection: large ? "row" : "column",
                        // At the largest sizes the two times do not fit side by side.
                        flexWrap: large ? "wrap" : "nowrap",
                        columnGap: large ? spacing.sm : 0,
                    }}
                >
                    <ThemedText
                        variant="footnote"
                        style={{
                            fontWeight: "600",
                            fontVariant: ["tabular-nums"],
                            color: quiet ? colors.textTertiary : colors.text,
                        }}
                    >
                        {starts}
                    </ThemedText>
                    {ends ? (
                        <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                            {ends}
                        </ThemedText>
                    ) : null}
                </View>
                <View style={{ flexDirection: "row", flex: large ? undefined : 1, gap: 10 }}>
                    <View
                        style={{
                            width: 4,
                            borderRadius: 2,
                            backgroundColor: event.color,
                            opacity: quiet ? 0.4 : 1,
                        }}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText
                            variant="callout"
                            numberOfLines={large ? (compact ? 2 : 4) : 2}
                            style={{
                                color: quiet ? colors.textTertiary : colors.text,
                                textDecorationLine: declined ? "line-through" : "none",
                            }}
                        >
                            {title}
                        </ThemedText>
                        {detail ? (
                            <ThemedText
                                variant="footnote"
                                numberOfLines={large ? 3 : 1}
                                style={
                                    soon ? { color: colors.accentText, fontWeight: "600" } : null
                                }
                            >
                                {detail}
                            </ThemedText>
                        ) : null}
                    </View>
                </View>
                {offer ? (
                    <Button
                        title={t.calendar.join}
                        accessibilityHint={format(t.calendar.joinHint, { title })}
                        variant="primary"
                        small
                        onPress={() => openAddress(join)}
                        style={large ? { alignSelf: "flex-start" } : undefined}
                    />
                ) : join && !large && !compact ? (
                    <SymbolView name="video" tintColor={colors.textTertiary} size={18} />
                ) : null}
            </View>
        </CardRow>
    );
}
