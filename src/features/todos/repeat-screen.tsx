/**
 * A to-do that comes again: its words, how often, until when, and its tag. New, or one there is,
 * which can also be paused and deleted. The to-dos that were made of it stay.
 */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Alert, View } from "react-native";

import { Button } from "@/components/button";
import { MenuRow, ValueRow } from "@/components/menu-row";
import { Message } from "@/components/message-view";
import { CardRow, type Place, ROW_START } from "@/components/rows";
import { Press } from "@/components/press";
import { SheetClose } from "@/components/sheet-close";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { EditForm } from "@/features/people/edit-form";
import { useSaving } from "@/features/people/use-my-profile";
import { openDay } from "@/features/pick/day";
import { openPick } from "@/features/pick/pick";
import { DaysField } from "@/features/projects/days-field";
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { isDueOn, nextDue, type RepeatSpec, ruleOf, specOf, weekdayOfDay } from "@shared/repeats";
import { TODO_TITLE_LENGTH } from "@shared/todo-server";

import { NotLoaded } from "./not-loaded";
import { fromMonday } from "./repeat-words";
import { tagOptions, TodoTagChip } from "./tag-chip";
import { useTodoActions, useTodos } from "./use-todos";

const EVERY = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
const ENDS = ["never", "on", "after"] as const;
const UNIT = { DAILY: "days", WEEKLY: "weeks", MONTHLY: "months", YEARLY: "years" } as const;
const NAME = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" } as const;
/** As the web app starts them. */
const NEW: RepeatSpec = { every: "DAILY", interval: 1, weekdays: [], ends: { kind: "never" } };
const TIMES = 10;

const monthOn = (day: string) => {
    const date = new Date(noonOf(day));
    date.setMonth(date.getMonth() + 1);
    return dateOf(date.getTime());
};

export function RepeatScreen({ id }: { id: number | null }) {
    const t = useMessages();
    const words = t.todoSetup.repeats;
    // The same words as a repeating task, where the two say the same thing.
    const same = t.taskRepeat;
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const todos = useTodoActions();
    const { repeats, tags, status } = useTodos(false);
    const repeat = repeats.find((one) => one.id === id);
    /** What was set here. What was not touched follows what the server has. */
    const [written, setWritten] = useState<{
        title?: string;
        tagId?: number | null;
        spec?: RepeatSpec;
        paused?: boolean;
    }>({});
    /** Deleted here: the screen keeps what it shows while it goes. */
    const [closing, setClosing] = useState(false);
    const [last, setLast] = useState(repeat);
    if (repeat && repeat !== last) setLast(repeat);
    const was = repeat ?? (closing ? last : undefined);
    const { busy, problem, clear, run } = useSaving({
        title: id === null ? words.new : words.edit,
        offline: t.todoSetup.offline,
        failed: t.todoSetup.failed,
    });

    if (id !== null && !was) {
        return (
            <>
                <SheetClose />
                {status === "ready" ? (
                    <Message icon="repeat" title={words.gone} />
                ) : (
                    <NotLoaded status={status} />
                )}
            </>
        );
    }

    const today = dateOf(now);
    const start = was?.start || today;
    const before = (was && specOf(was.rule)) || NEW;
    const spec = written.spec ?? before;
    const title = written.title ?? was?.title ?? "";
    const tagId = written.tagId === undefined ? (was?.tagId ?? null) : written.tagId;
    const paused = written.paused ?? !!was?.paused;
    const wanted = title.replace(/\s+/g, " ").trim();
    const ruled = written.spec !== undefined && ruleOf(spec) !== ruleOf(before);
    // Only what was changed is sent: the first day and the days already made stay.
    const change = {
        // Words that were not touched are not tidied behind the person's back.
        ...((!was || written.title !== undefined) && wanted !== was?.title && { title: wanted }),
        ...(tagId !== was?.tagId && { tagId }),
        ...(paused !== !!was?.paused && { paused }),
        ...(ruled && { rule: ruleOf(spec) }),
    };
    const changed = was ? Object.keys(change).length > 0 : wanted !== "";
    const set = (next: typeof written) => {
        clear();
        setWritten((old) => ({ ...old, ...next }));
    };
    const setSpec = (next: Partial<RepeatSpec>) => set({ spec: { ...spec, ...next } });

    const save = () =>
        void run(
            () =>
                todos!.saveRepeat(
                    id,
                    was ? change : { title: wanted, tagId, rule: ruleOf(spec), start, paused }
                ),
            () => {
                haptics.success();
                router.back();
            }
        );
    const remove = () =>
        Alert.alert(same.stopTitle, words.deleteBody, [
            { text: t.notes.folder.cancel, style: "cancel" },
            {
                text: same.stopAction,
                style: "destructive",
                onPress: () => {
                    setClosing(true);
                    void run(
                        () => todos!.removeRepeat(id!),
                        () => {
                            haptics.success();
                            router.back();
                        }
                    );
                },
            },
        ]);

    // A weekly one without days falls on the weekday of its first day.
    const weekdays = spec.weekdays.length ? spec.weekdays : [weekdayOfDay(start)];
    const rule = ruleOf(spec);
    const dueToday = !was && isDueOn(rule, start, today);
    const next = dueToday ? null : nextDue(rule, start, today);
    const tag = tags.find((one) => one.id === tagId);
    const interval = format(words[UNIT[spec.every]], { count: spec.interval });
    const endName = { never: words.never, on: words.onDay, after: words.after };
    return (
        <>
            <Stack.Screen options={{ title: id === null ? words.new : words.edit }} />
            <EditForm
                screen="todo-repeat"
                changed={changed}
                ready={!!todos && wanted !== ""}
                busy={busy}
                problem={problem}
                save={id === null ? words.add : undefined}
                onSave={save}
            >
                <TextField
                    label={words.words}
                    value={title}
                    maxLength={TODO_TITLE_LENGTH}
                    multiline
                    autoFocus={id === null}
                    submitBehavior="blurAndSubmit"
                    returnKeyType="done"
                    editable={!busy}
                    onChangeText={(text) => set({ title: text })}
                />
                {/* The rows have the margins of a list of their own. */}
                <View style={{ marginHorizontal: -spacing.md }}>
                    <MenuRow
                        place={{ first: true, last: false }}
                        onSheet
                        name={same.howOften}
                        value={words[NAME[spec.every]]}
                        disabled={busy}
                        items={EVERY.map((every) => ({
                            title: words[NAME[every]],
                            chosen: every === spec.every,
                            run: () =>
                                setSpec({
                                    every,
                                    ...(every === "WEEKLY" &&
                                        !spec.weekdays.length && {
                                            weekdays: [weekdayOfDay(start)],
                                        }),
                                }),
                        }))}
                    />
                    <Stepper
                        place={{ first: false, last: false }}
                        name={words.every}
                        value={interval}
                        count={spec.interval}
                        disabled={busy}
                        onChange={(n) => setSpec({ interval: n })}
                    />
                    <MenuRow
                        place={{ first: false, last: spec.ends.kind === "never" }}
                        onSheet
                        name={words.ends}
                        value={endName[spec.ends.kind]}
                        disabled={busy}
                        items={ENDS.map((kind) => ({
                            title: endName[kind],
                            chosen: kind === spec.ends.kind,
                            run: () => {
                                if (kind === spec.ends.kind) return;
                                setSpec({
                                    ends:
                                        kind === "never"
                                            ? { kind }
                                            : kind === "on"
                                              ? { kind, day: monthOn(today) }
                                              : { kind, count: TIMES },
                                });
                            },
                        }))}
                    />
                    {spec.ends.kind === "on" ? (
                        <DayRow
                            name={words.lastDay}
                            value={times.coming(noonOf(spec.ends.day), now)}
                            disabled={busy}
                            onPress={() =>
                                openDay(router, {
                                    title: words.lastDay,
                                    day: (spec.ends as { day: string }).day,
                                    ahead: true,
                                    onPick: (day) => day && setSpec({ ends: { kind: "on", day } }),
                                })
                            }
                        />
                    ) : null}
                    {spec.ends.kind === "after" ? (
                        <Stepper
                            place={{ first: false, last: true }}
                            name={words.count}
                            value={format(words.times, { count: spec.ends.count })}
                            count={spec.ends.count}
                            disabled={busy}
                            onChange={(count) => setSpec({ ends: { kind: "after", count } })}
                        />
                    ) : null}
                </View>
                {spec.every === "WEEKLY" ? (
                    <DaysField
                        label={words.onDays}
                        hint={null}
                        oneDay={words.oneDay}
                        days={weekdays.map(fromMonday)}
                        disabled={busy}
                        onChange={(days) => setSpec({ weekdays: days.map((day) => day % 7) })}
                    />
                ) : null}
                {paused || (!dueToday && !next) ? null : (
                    <ThemedText
                        variant="footnote"
                        accessibilityLiveRegion="polite"
                        style={{ paddingHorizontal: ROW_START }}
                    >
                        {dueToday
                            ? words.first
                            : format(words.next, { day: times.coming(noonOf(next!), now) })}
                    </ThemedText>
                )}
                {tags.length ? (
                    <View style={{ marginHorizontal: -spacing.md }}>
                        <ValueRow
                            place={{ first: true, last: true }}
                            onSheet
                            name={t.todos.tag}
                            value={tag?.name ?? t.todos.noTag}
                            shown={tag ? <TodoTagChip tag={tag} /> : undefined}
                            disabled={busy}
                            onPress={() =>
                                openPick(router, {
                                    title: t.todos.tag,
                                    options: [
                                        ...tagOptions(tags, tagId),
                                        {
                                            key: "none",
                                            name: t.todos.noTag,
                                            selected: tagId === null,
                                            shown: <ThemedText>{t.todos.noTag}</ThemedText>,
                                        },
                                    ],
                                    onPick: (key) =>
                                        set({ tagId: key === "none" ? null : Number(key) }),
                                })
                            }
                        />
                    </View>
                ) : null}
                {id === null ? null : (
                    <>
                        <Card>
                            <SwitchRow
                                first
                                title={same.pauseSwitch}
                                hint={words.pausedHint}
                                value={paused}
                                disabled={busy}
                                onChange={(on) => set({ paused: on })}
                            />
                        </Card>
                        <Button
                            variant="danger"
                            title={same.stop}
                            disabled={busy}
                            onPress={remove}
                        />
                    </>
                )}
            </EditForm>
        </>
    );
}

/** A count, with one less and one more. */
function Stepper({
    place,
    name,
    value,
    count,
    disabled,
    onChange,
}: {
    place: Place;
    name: string;
    value: string;
    count: number;
    disabled: boolean;
    onChange: (count: number) => void;
}) {
    const words = useMessages().todoSetup.repeats;
    const scale = useIconScale();
    const large = useLargeText();
    const step = (by: number) => {
        haptics.selection();
        onChange(count + by);
        announce(String(count + by));
    };
    const button = (icon: "minus" | "plus", label: string, off: boolean, by: number) => (
        <Press
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${label}`}
            accessibilityState={{ disabled: off }}
            disabled={off}
            onPress={() => step(by)}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
                opacity: off ? 0.3 : 1,
            }}
        >
            <SymbolView
                name={icon}
                weight="semibold"
                tintColor={colors.accentText}
                size={Math.min(17 * scale, 30)}
            />
        </Press>
    );
    return (
        <CardRow
            {...place}
            onSheet
            apart
            style={{
                flexDirection: large ? "column" : "row",
                alignItems: large ? "flex-start" : "center",
                justifyContent: "space-between",
                columnGap: spacing.md,
                minHeight: 52,
                paddingVertical: spacing.xs,
            }}
        >
            <ThemedText>{name}</ThemedText>
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    alignSelf: large ? "stretch" : undefined,
                    justifyContent: "flex-end",
                }}
            >
                <ThemedText
                    style={{
                        flexShrink: 1,
                        color: colors.textSecondary,
                        fontVariant: ["tabular-nums"],
                        marginEnd: spacing.xs,
                    }}
                >
                    {value}
                </ThemedText>
                {button("minus", words.fewer, disabled || count <= 1, -1)}
                {button("plus", words.more, disabled || count >= 999, 1)}
            </View>
        </CardRow>
    );
}

function DayRow({
    name,
    value,
    disabled,
    onPress,
}: {
    name: string;
    value: string;
    disabled: boolean;
    onPress: () => void;
}) {
    const large = useLargeText();
    return (
        <CardRow
            first={false}
            last
            onSheet
            label={`${name}, ${value}`}
            onPress={disabled ? undefined : onPress}
            style={{
                flexDirection: large ? "column" : "row",
                alignItems: large ? "flex-start" : "center",
                justifyContent: "space-between",
                columnGap: spacing.md,
                minHeight: 52,
                paddingVertical: spacing.sm,
            }}
        >
            <ThemedText>{name}</ThemedText>
            <ThemedText style={{ color: colors.accentText }}>{value}</ThemedText>
        </CardRow>
    );
}
