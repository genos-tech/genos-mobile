/**
 * A to-do at once: the words, the day, and the field stays for the next one. It is written on the
 * device first, so it is on the list without a connection too.
 */
import { useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { ChoiceChip } from "@/components/choice-chip";
import { ThemedText } from "@/components/themed-text";
import { useChoice } from "@/features/choices/choices";
import { openDay } from "@/features/pick/day";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useToday } from "@/platform/use-today";
import { colors, spacing, type } from "@/theme";
import { format } from "@shared/format";
import { dayOf } from "@shared/task-list";
import { TODO_TITLE_LENGTH } from "@shared/todo-server";

import { tagColors } from "./tag-chip";
import { useTodoActions, useTodos } from "./use-todos";

export function NewTodoScreen() {
    const t = useMessages();
    const times = useTimes();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const now = useToday();
    const todos = useTodoActions();
    const { tags } = useTodos(false);
    // The list may show one tag only: what is added here belongs to it, or it would not be seen.
    const [filter] = useChoice("todoTag");
    const [tagged, setTagged] = useState(true);
    const tag = tags.find(({ id }) => id === filter);
    /** Null is the day it is added on. */
    const [day, setDay] = useState<string | null>(null);
    const [text, setText] = useState("");
    const [said, setSaid] = useState<{ text: string; failed?: boolean } | null>(null);
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    const today = dateOf(now);
    const next = new Date(now);
    next.setDate(next.getDate() + 1);
    const tomorrow = dateOf(next.getTime());

    const typed = useRef("");
    /** False once the sheet is gone: then a failure needs an alert. */
    const open = useRef(true);
    const write = (value: string) => {
        typed.current = value;
        setText(value);
    };
    const savedOn = (on: string) =>
        on === today
            ? t.capture.saved.todo
            : on === tomorrow
              ? t.capture.saved.todoTomorrow
              : format(t.capture.saved.todoLater, { day: times.coming(dayOf(on), now, "inside") });

    const add = async () => {
        const words = typed.current;
        const title = words.replace(/\s+/g, " ").trim();
        if (!title) return;
        const on = day ?? dateOf(Date.now());
        // Gone from the field at once, so that the next one can be typed.
        write("");
        try {
            if (!todos) throw new Error("not open");
            await todos.add({ title, day: on, tagId: (tagged && tag?.id) || null });
        } catch {
            haptics.error();
            // Back into the field, unless the sheet is gone or the next one is being typed.
            if (open.current && !typed.current) {
                write(words);
                setSaid({ text: t.capture.notKept, failed: true });
                announce(t.capture.notKept);
            } else {
                Alert.alert(format(t.capture.refusedItem, { title }));
            }
            return;
        }
        haptics.success();
        setSaid({ text: savedOn(on) });
        announce(savedOn(on));
    };

    // Also when the sheet is closed with words in the field, or the app is left: nothing typed is
    // lost.
    const addTyped = useRef(add);
    useEffect(() => {
        addTyped.current = add;
    });
    useEffect(() => {
        open.current = true;
        const listening = AppState.addEventListener("change", (state) => {
            if (state !== "active") void addTyped.current();
        });
        return () => {
            listening.remove();
            open.current = false;
            void addTyped.current();
        };
    }, []);
    // Back from the sheet of days: the keyboard comes up again.
    useFocusEffect(useCallback(() => field.current?.focus(), []));

    const chosen = day && day !== today && day !== tomorrow ? day : null;
    return (
        <View
            style={{
                gap: spacing.sm,
                paddingTop: spacing.lg,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.sm,
            }}
        >
            <TextInput
                ref={field}
                value={text}
                onChangeText={(value) => {
                    write(value);
                    if (value) setSaid(null);
                }}
                autoFocus
                multiline
                scrollEnabled={false}
                maxFontSizeMultiplier={2.5}
                maxLength={TODO_TITLE_LENGTH}
                returnKeyType="next"
                // The keyboard stays for the next one.
                submitBehavior="submit"
                onSubmitEditing={() => void add()}
                accessibilityLabel={t.todos.newWords}
                placeholder={t.todos.newWords}
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.accent}
                style={[
                    type.title3.style,
                    {
                        fontWeight: "400",
                        paddingHorizontal: spacing.xs,
                        paddingVertical: spacing.sm,
                        writingDirection: "auto",
                        color: colors.text,
                    },
                ]}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                <ChoiceChip
                    name={t.time.today}
                    selected={day === null || day === today}
                    onPress={() => setDay(null)}
                />
                <ChoiceChip
                    name={t.todos.tomorrow}
                    selected={day === tomorrow}
                    onPress={() => setDay(tomorrow)}
                />
                <ChoiceChip
                    name={chosen ? times.coming(dayOf(chosen), now) : t.todos.anotherDay}
                    selected={!!chosen}
                    onPress={() =>
                        openDay(router, {
                            title: t.todos.day,
                            day: day ?? today,
                            ahead: true,
                            // Today stays "today", also past midnight.
                            onPick: (picked) =>
                                setDay(picked === dateOf(Date.now()) ? null : picked),
                        })
                    }
                />
                {tag ? (
                    <ChoiceChip
                        name={tag.name}
                        tint={tagColors(tag)}
                        selected={tagged}
                        onPress={() => setTagged((was) => !was)}
                    />
                ) : null}
            </View>
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: spacing.sm,
                }}
            >
                {/* Its room is there from the start, so the sheet does not grow at the first one. */}
                <ThemedText
                    variant="footnote"
                    accessibilityLiveRegion="polite"
                    style={{
                        flex: 1,
                        paddingHorizontal: spacing.xs,
                        color: said?.failed ? colors.danger : colors.textSecondary,
                    }}
                >
                    {said?.text ?? ""}
                </ThemedText>
                {/* What is in the field is added as the sheet closes. */}
                <Button
                    variant="link"
                    title={text.trim() ? t.todos.addIt : t.todos.closeAdd}
                    onPress={() => router.back()}
                />
            </View>
        </View>
    );
}
