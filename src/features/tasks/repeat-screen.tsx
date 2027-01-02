/**
 * The repeat of a project task: how often, on which days, how early the task is made, the dates
 * that follow, and pausing or stopping it. Nothing changes before "Save", but "Stop", which asks.
 */
import { openScreen } from "@/features/links/open-address";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";

import { Button } from "@/components/button";
import { TakingShape } from "@/components/loading/taking-shape";
import { MenuRow, ValueRow } from "@/components/menu-row";
import { Message } from "@/components/message-view";
import { ROW_START } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { EditForm } from "@/features/people/edit-form";
import { useSaving } from "@/features/people/use-my-profile";
import { openPick } from "@/features/pick/pick";
import { DaysField } from "@/features/projects/days-field";
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { markScreenOpened } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { ApiError } from "@shared/api";
import { format } from "@shared/format";
import {
    DAYS_BEFORE,
    FREQUENCIES,
    isWholeRule,
    nextDates,
    type RepeatAnswer,
    type RepeatRule,
    sameRule,
    startRule,
    type TaskRepeat,
    weekdayOf,
} from "@shared/task-repeat";

import { usePage, useTasks } from "./use-tasks";

/** Today where the repeat lives, or where this phone is. */
function todayIn(timeZone: string | undefined, now: number): string {
    try {
        const said = new Intl.DateTimeFormat("en-US", {
            timeZone: timeZone || undefined,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(now);
        const [, month, day, year] = /^(\d\d)\/(\d\d)\/(\d{4})/.exec(said)!;
        return `${year}-${month}-${day}`;
    } catch {
        return dateOf(now);
    }
}

export function TaskRepeatScreen({ id }: { id: string }) {
    const t = useMessages();
    const tasks = useTasks();
    /** Undefined until the server has said, and false when it cannot. */
    const [answer, setAnswer] = useState<RepeatAnswer | null | false>(null);
    const [tried, setTried] = useState(0);
    useEffect(() => {
        if (!tasks) return;
        let here = true;
        void tasks
            .ask((server) => server.repeat(id))
            .then((found) => here && setAnswer(found))
            .catch(() => here && setAnswer(false));
        return () => {
            here = false;
        };
    }, [tasks, id, tried]);

    if (answer) return <Form id={id} answer={answer} />;
    const retry = () => {
        setAnswer(null);
        setTried(tried + 1);
    };
    return (
        <>
            <SheetClose />
            {answer === false ? (
                <Message icon="exclamationmark.circle" title={t.error.title}>
                    <Button title={t.error.retry} onPress={retry} />
                </Message>
            ) : (
                <TakingShape shape="sheet" />
            )}
        </>
    );
}

function Form({ id, answer }: { id: string; answer: RepeatAnswer }) {
    const t = useMessages();
    const words = t.taskRepeat;
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const tasks = useTasks();
    const page = usePage(`task:${id}`);
    const due = page.value?.task.due ?? null;
    /** As it was when the sheet opened: what is compared with what is chosen here. */
    const [{ repeat, planAllows }] = useState(answer);
    const [opened] = useState(() => Date.now());
    const [rule, setRule] = useState<RepeatRule | null>(null);
    const [paused, setPaused] = useState(!!repeat?.paused);
    const { busy, problem, clear, run } = useSaving({
        title: words.name,
        offline: words.offline,
        failed: words.failed,
        forbidden: words.noAccess,
    });
    useEffect(() => markScreenOpened("task-repeat-asked"), []);

    // The instant, not this phone's midnight: in the repeat's time zone that can be yesterday.
    // `useToday` draws the sheet again when the day turns.
    const today = todayIn(repeat?.timeZone, Math.max(opened, now));
    const shown = rule ?? startRule(repeat, due ?? today);
    const ruled = !repeat || !sameRule(shown, repeat);
    const pausing = !!repeat && paused !== repeat.paused;
    const locked = busy || !planAllows;
    const set = (next: Partial<RepeatRule>) => {
        clear();
        setRule({ ...shown, ...next });
    };

    /** The server's own reason, in the person's language. */
    const reason = (error: unknown): string | null => {
        if (!(error instanceof ApiError)) return null;
        const named: Record<string, string> = {
            plan_required: words.notAvailable,
            not_on_project: words.notOnProject,
            too_many_repeats: words.tooMany,
            too_many_open: words.pausedTooMany,
            archived: words.archived,
        };
        return named[error.code ?? ""] ?? (error.kind === "not-found" ? words.gone : null);
    };
    const change = (work: () => Promise<void>) =>
        void run(
            work,
            () => {
                haptics.success();
                router.back();
            },
            reason
        );
    const save = () =>
        change(async () => {
            const pause = () => tasks!.relate(id, (server) => server.pauseRepeat(id, paused));
            // Resuming first: the server can refuse it, and then nothing was stored.
            if (pausing && !paused) await pause();
            if (ruled && planAllows) {
                await tasks!.relate(id, (server) => server.setRepeat(id, shown));
            }
            if (pausing && paused) await pause();
        });
    const stop = () =>
        Alert.alert(words.stopTitle, words.stopBody, [
            { text: t.notes.folder.cancel, style: "cancel" },
            {
                text: words.stopAction,
                style: "destructive",
                onPress: () => change(() => tasks!.relate(id, (server) => server.stopRepeat(id))),
            },
        ]);
    // For the pictures, which cannot tap a menu.
    useTestPress("repeat-weekly", () =>
        set({ frequency: "weekly", weekdays: [0, weekdayOf(due ?? today)] })
    );
    useTestPress("repeat-stop", repeat ? stop : null);

    const dates = nextDates(shown, today, due, repeat, 3);
    // The server's own word, while the rule is the one it knows.
    const next = (!ruled && repeat?.nextDate) || dates[0];
    const later = dates.filter((day) => day > (next ?? "")).slice(0, 2);
    const day = (value: string) => times.coming(noonOf(value), now, "inside");
    const preview = paused
        ? [words.pausedHint, words.pausedDetail]
        : !isWholeRule(shown)
          ? // The days say it themselves.
            []
          : next
            ? [
                  format(words.next, { date: times.date(next) }),
                  format(words.nextThen, { dates: later.map(day).join(words.listComma) }),
              ]
            : [];
    const why = repeat?.paused ? pausedWords(repeat, words) : null;
    const notice = why ?? (planAllows ? null : words.notAvailable);
    const before = (count: number) =>
        count ? format(words.daysBefore, { count }) : words.onThatDay;
    const monthly = shown.frequency === "monthly";
    const early = monthly || shown.frequency === "weekly";

    return (
        <EditForm
            screen="task-repeat"
            changed={pausing || (planAllows && (repeat ? ruled : rule !== null))}
            fresh={!repeat && planAllows}
            ready={!!tasks && isWholeRule(shown)}
            busy={busy}
            problem={problem}
            save={repeat ? undefined : words.name}
            // A new one is confirmed with the repeat sign alone (Ken, 2026-12-27, MIP-4142).
            saveIcon={repeat ? undefined : "repeat"}
            onSave={save}
        >
            {notice ? (
                <ThemedText
                    variant="footnote"
                    accessibilityLiveRegion="polite"
                    style={{ paddingHorizontal: ROW_START, color: colors.warn }}
                >
                    {notice}
                </ThemedText>
            ) : null}
            {/* The rows have the margins of a list of their own. */}
            <View style={{ marginHorizontal: -spacing.md }}>
                <MenuRow
                    place={{ first: true, last: !early }}
                    onSheet
                    name={words.howOften}
                    value={words[shown.frequency]}
                    disabled={locked}
                    items={FREQUENCIES.map((frequency) => ({
                        title: words[frequency],
                        chosen: frequency === shown.frequency,
                        run: () => set({ frequency }),
                    }))}
                />
                {monthly ? (
                    <ValueRow
                        place={{ first: false, last: false }}
                        onSheet
                        name={words.onDay}
                        value={format(words.dayValue, { day: shown.monthDay ?? 1 })}
                        disabled={locked}
                        onPress={() =>
                            openPick(router, {
                                title: words.onDay,
                                options: Array.from({ length: 31 }, (_, index) => ({
                                    key: String(index + 1),
                                    name: format(words.dayValue, { day: index + 1 }),
                                    selected: index + 1 === shown.monthDay,
                                    shown: (
                                        <ThemedText>
                                            {format(words.dayValue, { day: index + 1 })}
                                        </ThemedText>
                                    ),
                                })),
                                onPick: (key) => set({ monthDay: Number(key) }),
                            })
                        }
                    />
                ) : null}
                {early ? (
                    <MenuRow
                        place={{ first: false, last: true }}
                        onSheet
                        name={words.createIt}
                        value={before(shown.daysBefore)}
                        disabled={locked}
                        items={DAYS_BEFORE.map((count) => ({
                            title: before(count),
                            chosen: count === shown.daysBefore,
                            run: () => set({ daysBefore: count }),
                        }))}
                    />
                ) : null}
            </View>
            {shown.frequency === "weekly" ? (
                <DaysField
                    label={words.onDays}
                    hint={null}
                    oneDay={words.pickADay}
                    days={shown.weekdays.map((one) => one + 1)}
                    disabled={locked}
                    onChange={(days) => set({ weekdays: days.map((one) => one - 1) })}
                />
            ) : null}
            {preview.length ? (
                <View
                    accessible
                    accessibilityLiveRegion="polite"
                    style={{ paddingHorizontal: ROW_START, gap: 2 }}
                >
                    <ThemedText variant="footnote" style={{ color: colors.text }}>
                        {preview[0]}
                    </ThemedText>
                    <ThemedText variant="footnote">{preview[1]}</ThemedText>
                </View>
            ) : null}
            {repeat ? (
                <>
                    <Card>
                        <SwitchRow
                            first
                            title={words.pauseSwitch}
                            value={paused}
                            // Without the right to set one, it can be paused and not resumed.
                            disabled={busy || (!planAllows && paused && !pausing)}
                            onChange={(on) => {
                                clear();
                                setPaused(on);
                            }}
                        />
                    </Card>
                    {repeat.earlierOpen?.taskId ? (
                        <Button
                            variant="link"
                            title={`${words.earlier} · ${format(words.earlierOpen, { count: repeat.earlierOpen.count })}`}
                            onPress={() => {
                                const { taskId } = repeat.earlierOpen!;
                                router.back();
                                openScreen({ screen: "task", id: taskId! });
                            }}
                        />
                    ) : null}
                    <Button variant="danger" title={words.stop} disabled={busy} onPress={stop} />
                </>
            ) : null}
        </EditForm>
    );
}

/** Why it is paused, when that was not somebody's own choice. */
function pausedWords(
    repeat: TaskRepeat,
    words: ReturnType<typeof useMessages>["taskRepeat"]
): string | null {
    switch (repeat.pausedReason) {
        case "too_many_open":
            return words.pausedTooMany;
        case "no_tasks":
            return words.pausedNoTasks;
        case "plan":
            return words.pausedUnavailable;
        case "no_owner":
            return words.pausedNoOwner;
        default:
            return null;
    }
}
