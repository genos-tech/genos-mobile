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
    const [day, setDay] = useState(due);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** Not saved yet, with how to. */
    const waiting = useRef<(() => void) | null>(null);
    const save = () => {
        clearTimeout(timer.current);
        waiting.current?.();
        waiting.current = null;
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
                    setDay(next);
                    clearTimeout(timer.current);
                    waiting.current = next === due ? null : () => onSave(next);
                    timer.current = setTimeout(save, SAVE_MS);
                }}
            />
            {due ? (
                <Button
                    title={t.tasks.groups.none}
                    variant="link"
                    onPress={() => {
                        waiting.current = null;
                        onSave(null);
                        onClose();
                    }}
                />
            ) : null}
        </View>
    );
}
