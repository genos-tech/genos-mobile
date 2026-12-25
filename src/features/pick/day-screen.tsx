import DateTimePicker from "@react-native-community/datetimepicker";
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, radius, spacing, useIconScale } from "@/theme";
import { dayOf } from "@shared/task-list";

import { currentDay, onlyTurned, quickDays } from "./day";

/** The days that are chosen most, one tap each, over the system's calendar for all others. */
export function DayScreen() {
    const t = useMessages();
    const times = useTimes();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const now = useToday();
    const [request] = useState(currentDay);
    /** Where the wheel of the calendar stopped: the check at the top takes it. */
    const [turned, setTurned] = useState<string | null>(null);
    const today = dateOf(now);
    const shown = useRef(request?.day ?? today);
    /** At once, and not from the next drawing on: the wheel is faster than that. */
    const wheeled = useRef(false);
    /** One tap counts, also while the sheet is still on its way down. */
    const picked = useRef(false);
    if (!request) return null;

    const pick = (day: string | null) => {
        if (picked.current) return;
        picked.current = true;
        router.back();
        if (day !== request.day) request.onPick(day);
    };
    const choices: { day: string | null; name: string }[] = quickDays(today).map((day) => ({
        day,
        name: times.coming(dayOf(day), now),
    }));
    if (request.none) choices.push({ day: null, name: request.none });
    return (
        <>
            <Stack.Screen options={{ title: request.title }} />
            <Stack.Toolbar placement="right">
                {turned && turned !== request.day ? (
                    <Stack.Toolbar.Button
                        icon="checkmark"
                        variant="done"
                        tintColor={colors.accent}
                        accessibilityLabel={`${t.pick.take}, ${times.coming(dayOf(turned), now)}`}
                        onPress={() => pick(turned)}
                    />
                ) : null}
            </Stack.Toolbar>
            <ScrollView
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={{
                    gap: spacing.sm,
                    paddingTop: spacing.sm,
                    paddingHorizontal: spacing.md,
                    paddingBottom: insets.bottom + spacing.sm,
                }}
            >
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                    {choices.map(({ day, name }) => (
                        <Quick
                            key={day ?? "none"}
                            name={name}
                            selected={day === request.day}
                            onPress={() => pick(day)}
                        />
                    ))}
                </View>
                {/* PLACEHOLDER on Android, where the system's picker is a dialog of its own. */}
                {Platform.OS === "ios" ? (
                    <DateTimePicker
                        testID="calendar"
                        mode="date"
                        display="inline"
                        // It is only the first day it shows: nothing is chosen by opening it.
                        value={new Date(dayOf(turned ?? request.day ?? today))}
                        minimumDate={request.ahead ? new Date(dayOf(today)) : undefined}
                        accentColor={colors.accentText as string}
                        // The system gives it a width of its own, less than the sheet's.
                        style={{ alignSelf: "center" }}
                        onValueChange={(_event, date) => {
                            const next = dateOf(date.getTime());
                            // The wheel tells of the day it stopped at more than once.
                            if (wheeled.current && next === shown.current) return;
                            const wheel = onlyTurned(
                                shown.current,
                                next,
                                request.ahead ? today : undefined
                            );
                            shown.current = next;
                            wheeled.current = wheel;
                            if (wheel) setTurned(next);
                            else pick(next);
                        }}
                    />
                ) : null}
            </ScrollView>
        </>
    );
}

function Quick({
    name,
    selected,
    onPress,
}: {
    name: string;
    selected: boolean;
    onPress: () => void;
}) {
    const scale = useIconScale();
    const color = selected ? colors.accentText : colors.text;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={onPress}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.md,
                borderRadius: radius.full,
                backgroundColor: selected ? colors.accentSubtle : colors.sheetFill,
                opacity: pressed ? 0.6 : 1,
            })}
        >
            {selected ? (
                <SymbolView
                    name="checkmark"
                    weight="semibold"
                    tintColor={color}
                    size={14 * scale}
                />
            ) : null}
            <ThemedText variant="secondary" style={{ fontWeight: "500", color, flexShrink: 1 }}>
                {name}
            </ThemedText>
        </Pressable>
    );
}
