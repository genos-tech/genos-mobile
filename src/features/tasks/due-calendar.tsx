import DateTimePicker from "@react-native-community/datetimepicker";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ROW_START } from "@/components/rows";
import { useMessages } from "@/i18n";
import { dateOf } from "@/i18n/time";
import { colors, spacing } from "@/theme";
import { dayOf } from "@shared/task-list";

/** Its wheel for month and year passes many days: only where it stops is saved. */
const SAVE_MS = 600;

/** The system's calendar, under the row that shows the day. */
export function DueCalendar({
    due,
    today,
    onSave,
    onClose,
}: {
    due: string | null;
    today: number;
    onSave: (due: string | null) => void;
    onClose: () => void;
}) {
    const t = useMessages();
    /** Chosen and not saved yet. After that the task itself says which day it is. */
    const [picked, setPicked] = useState<string | null>(null);
    const day = picked ?? due;
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** Not saved yet, with how to. */
    const waiting = useRef<(() => void) | null>(null);
    const save = () => {
        clearTimeout(timer.current);
        const send = waiting.current;
        waiting.current = null;
        send?.();
        setPicked(null);
    };
    const last = useRef(save);
    useEffect(() => {
        last.current = save;
    });
    useEffect(() => () => last.current(), []);

    return (
        <View
            style={{
                marginHorizontal: spacing.md,
                paddingHorizontal: spacing.sm,
                paddingBottom: spacing.sm,
                backgroundColor: colors.surface,
            }}
        >
            {/* The row that follows is a part of the same card. */}
            <View
                style={{
                    position: "absolute",
                    bottom: 0,
                    end: 0,
                    start: ROW_START,
                    height: StyleSheet.hairlineWidth,
                    backgroundColor: colors.separator,
                }}
            />
            <DateTimePicker
                testID="due-calendar"
                mode="date"
                display="inline"
                // It is only the first day it shows: nothing is chosen by opening it.
                value={new Date(day ? dayOf(day) : today)}
                accentColor={colors.accentText as string}
                onValueChange={(_event, date) => {
                    const next = dateOf(date.getTime());
                    setPicked(next);
                    clearTimeout(timer.current);
                    waiting.current = next === due ? null : () => onSave(next);
                    timer.current = setTimeout(save, SAVE_MS);
                }}
            />
            <Button
                // Without a day the calendar starts on today, and does not tell when that is tapped.
                title={due ? t.tasks.groups.none : t.tasks.groups.today}
                variant="link"
                onPress={() => {
                    waiting.current = null;
                    onSave(due ? null : dateOf(today));
                    onClose();
                }}
            />
        </View>
    );
}
