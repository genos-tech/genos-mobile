/** One event of the calendar: when, the call, who, and what it says. Read from the device's copy. */
import { Stack } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { openAddress } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { type Answer, type CalendarEvent, dayOf } from "@shared/calendar";

import { useCalendar, useNow } from "./use-calendar";
import { useCalendarWords } from "./words";

const ANSWERS: Record<Answer, { icon: SymbolViewProps["name"]; color: "ok" | "danger" | "warn" }> =
    {
        yes: { icon: "checkmark.circle.fill", color: "ok" },
        no: { icon: "xmark.circle.fill", color: "danger" },
        maybe: { icon: "questionmark.circle.fill", color: "warn" },
        waiting: { icon: "circle.dashed", color: "warn" },
    };

/** An address in a text, without what ends the sentence around it. */
const ADDRESS = /(https:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]}。、）])/g;

function Linked({ text }: { text: string }) {
    return (
        <ThemedText selectable>
            {text.split(ADDRESS).map((part, at) =>
                // The split puts every address at an odd place.
                at % 2 ? (
                    <Text
                        key={at}
                        accessibilityRole="link"
                        onPress={() => openAddress(part)}
                        style={{ color: colors.accentText }}
                    >
                        {part}
                    </Text>
                ) : (
                    part
                )
            )}
        </ThemedText>
    );
}

function Event({ event, now }: { event: CalendarEvent; now: number }) {
    const t = useMessages();
    const words = useCalendarWords();
    const [day, time] = words.when(event, dayOf(now));
    const soon = words.soon(event, now);
    const join = event.join;
    const place = event.place;
    return (
        <>
            <View style={{ gap: spacing.xs, paddingHorizontal: spacing.md }}>
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    selectable
                    style={{ marginTop: spacing.sm }}
                >
                    {words.title(event)}
                </ThemedText>
                <ThemedText>{day}</ThemedText>
                <ThemedText>{time}</ThemedText>
                {soon ? (
                    <ThemedText style={{ color: colors.accentText, fontWeight: "600" }}>
                        {soon}
                    </ThemedText>
                ) : null}
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <View
                        style={{
                            width: 12,
                            height: 12,
                            borderRadius: 6,
                            backgroundColor: event.color,
                        }}
                    />
                    <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                        {event.calendar}
                    </ThemedText>
                </View>
            </View>
            {join ? (
                <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}>
                    <Button
                        title={t.calendar.join}
                        variant="primary"
                        icon={
                            <SymbolView name="video.fill" tintColor={colors.onAccent} size={18} />
                        }
                        onPress={() => openAddress(join)}
                    />
                </View>
            ) : null}
            {place ? (
                <View style={{ padding: spacing.md, paddingBottom: 0, gap: spacing.xs }}>
                    <ThemedText variant="footnote">{t.calendar.place}</ThemedText>
                    <Linked text={place} />
                </View>
            ) : null}
            {event.people.length ? (
                <>
                    <Heading text={t.calendar.people} count={event.people.length} />
                    <View style={{ marginHorizontal: spacing.md }}>
                        {event.people.map((person, at) => (
                            <CardRow
                                key={person.email}
                                {...placeOf(at, event.people.length)}
                                label={`${person.name}, ${t.calendar.answers[person.answer]}`}
                            >
                                <View
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: spacing.sm,
                                        paddingVertical: 10,
                                    }}
                                >
                                    <SymbolView
                                        name={ANSWERS[person.answer].icon}
                                        tintColor={
                                            person.answer === "waiting"
                                                ? colors.textTertiary
                                                : colors[ANSWERS[person.answer].color]
                                        }
                                        size={20}
                                    />
                                    <View style={{ flex: 1 }}>
                                        <ThemedText variant="callout">
                                            {person.me ? t.calendar.you : person.name}
                                        </ThemedText>
                                    </View>
                                    <ThemedText variant="footnote">
                                        {t.calendar.answers[person.answer]}
                                    </ThemedText>
                                </View>
                            </CardRow>
                        ))}
                    </View>
                </>
            ) : null}
            {event.notes ? (
                <View style={{ padding: spacing.md }}>
                    <Linked text={event.notes} />
                </View>
            ) : null}
            {event.link ? (
                <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}>
                    <Button
                        title={t.calendar.openGoogle}
                        variant="link"
                        onPress={() => openAddress(event.link!)}
                    />
                </View>
            ) : null}
        </>
    );
}

export function EventScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const now = useNow();
    const { copy, loading } = useCalendar();
    const found = copy?.events.find((one) => one.key === id) ?? null;
    // One that left the list while it is read stays.
    const [kept, setKept] = useState<CalendarEvent | null>(null);
    if (found && found !== kept) setKept(found);
    const event = found ?? kept;
    const ready = !!event || !loading;
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    return (
        <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: colors.grouped }}
            contentContainerStyle={{ paddingBottom: spacing.xl }}
        >
            <Stack.Screen options={{ title: "" }} />
            {event ? (
                <Event event={event} now={now} />
            ) : ready ? (
                <EmptyPlace>
                    <Message
                        icon="calendar"
                        title={t.calendar.gone.title}
                        body={t.calendar.gone.body}
                    />
                </EmptyPlace>
            ) : null}
        </ScrollView>
    );
}
