/** The to-dos as a part of the Tasks tab: its rows, what stands there without any, its filter. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ReactElement, useMemo, useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Menu, type MenuItem } from "@/components/menu";
import { Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { firstFew, useShowAll } from "@/components/show-more-row";
import { useChoice } from "@/features/choices/choices";
import { retryData } from "@/features/data/data";
import { Chip } from "@/features/tasks/filter";
import { Line, type ListRow } from "@/features/tasks/task-list";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useMessages } from "@/i18n";
import { dateOf, daysBetween, useTimes } from "@/i18n/time";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { nextDue } from "@shared/repeats";
import { arrange, openCount, type TagFilter, type TodoEntry } from "@shared/todo-list";

import { Fold } from "./fold";
import { RepeatLine, TodoLine } from "./todo-line";
import { tagColors } from "./tag-chip";
import { useTodoActs } from "./use-todo-acts";
import { usePutBack, useTick, useTodoActions, useTodos } from "./use-todos";

const ROW_ABOVE = 11;

export interface TodoPart {
    ready: boolean;
    rows: ListRow[];
    /** What stands there when there are no rows. */
    empty: ReactElement;
    /** Above the rows. */
    header: ReactElement;
    /** For the bar: the filter by tag. Null while there is no tag. */
    menu: ReactElement | null;
    /** Quick capture for a to-do, with the tag that is shown. */
    add: () => void;
    refresh: () => Promise<unknown> | void;
}

/** `front`: it is the part that is shown. */
export function useTodoPart(front: boolean): TodoPart {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const router = useRouter();
    const large = useLargeText();
    const todos = useTodoActions();
    const { status, todos: all, tags, repeats, asOf, offline, putBack } = useTodos(front);
    const { tick, stays } = useTick();
    const acts = useTodoActs();
    const [chosen, setTag] = useChoice("todoTag");
    const [open, setOpen] = useChoice("todoOpen");
    const { isOpen, toggle } = useShowAll();
    const allToday = isOpen("todo:today");
    // Added while the list was looked at: it is seen, wherever in its section it is.
    const [before, setBefore] = useState<Set<string> | null>(null);
    usePutBack(putBack);
    const ready = status === "ready" || all.length > 0;
    useTestPress(
        "todo-folds",
        ready ? () => setOpen({ coming: true, done: true, earlier: true }) : null
    );

    if (before === null && status === "ready") setBefore(new Set(all.map(({ key }) => key)));

    const first = all.find(({ done, parentId }) => !done && parentId === null);
    useTestPress("todo-tick", ready && first ? () => tick(first, true) : null);

    // A tag can be deleted on the web while it is the filter here.
    const isThere = typeof chosen !== "number" || tags.some(({ id }) => id === chosen);
    const tag = isThere ? chosen : "all";
    useTestPress("todo-filtered", tags[0] ? () => setTag(tags[0]!.id) : null);
    const shownTag = tags.find(({ id }) => id === tag);
    const tagName =
        tag === "all"
            ? ""
            : tag === "none"
              ? t.todos.noTag
              : tags.find(({ id }) => id === tag)!.name;

    const rows = useMemo((): ListRow[] => {
        const byId = new Map(tags.map((one) => [one.id, one]));
        const options = { today: dateOf(today), isToday: (at: number) => !daysBetween(at, today) };
        let swiped = !TEST_PRESSES;
        const lines = (entries: readonly TodoEntry[], showDay: boolean, more = 0): ListRow[] => {
            const shown = entries.flatMap(({ todo, parts }) => [
                { todo, part: false },
                ...parts.map((one) => ({ todo: one, part: true })),
            ]);
            return shown.map(({ todo, part }, index) => {
                const isSwiped = !swiped && !part;
                if (isSwiped) swiped = true;
                return {
                    key: `todo:${todo.key}`,
                    shown: (
                        <TodoLine
                            todo={todo}
                            part={part}
                            showDay={showDay && !part}
                            tag={part || todo.tagId === null ? undefined : byId.get(todo.tagId)}
                            today={today}
                            times={times}
                            onTick={tick}
                            acts={acts}
                            testPress={isSwiped ? "todo-swipe" : undefined}
                            {...placeOf(index, shown.length + more)}
                        />
                    ),
                };
            });
        };
        const groups = arrange(all, { ...options, tag, stays });
        const again = repeats
            .filter(({ paused }) => !paused)
            .filter(({ tagId }) => tag === "all" || tagId === (tag === "none" ? null : tag))
            .flatMap((repeat) => {
                const next = nextDue(repeat.rule, repeat.start, options.today);
                return next ? { repeat, next } : [];
            })
            .sort((a, b) => a.next.localeCompare(b.next));
        const isEmpty = !Object.values(groups).some((entries) => entries.length);
        if (isEmpty && !again.length) return [];
        // Today's alone are the whole list, which is not cut.
        const others =
            groups.earlier.length + groups.coming.length + groups.done.length + again.length;
        const { shown: firstToday, more: longToday } = firstFew(groups.today, allToday || !others);
        const added = groups.today
            .slice(firstToday.length)
            .filter(({ todo }) => before && !before.has(todo.key));
        const todays = [...firstToday, ...added];
        const moreToday =
            longToday && !!others && todays.length + (allToday ? -1 : 0) < groups.today.length;
        const { shown: earlier, more: longEarlier } = firstFew(groups.earlier, open.earlier);
        /** The row that shows the rest of a section, and closes it again. */
        const more = (key: "today" | "earlier", count: number, shownAll: boolean): ListRow => ({
            key: `more:${key}`,
            more: {
                name: t.todos[key],
                heading: `heading:${key}`,
                count,
                open: shownAll,
                toggle: () =>
                    key === "today"
                        ? toggle("todo:today")
                        : setOpen((now) => ({ ...now, earlier: !now.earlier })),
            },
            first: false,
            last: true,
        });
        const fold = (which: "coming" | "done", text: string): ListRow[] => {
            const entries = groups[which];
            const repeating = which === "coming" ? again : [];
            const count = entries.length + repeating.length;
            if (!count) return [];
            return [
                {
                    key: `fold:${which}`,
                    shown: (
                        <Fold
                            text={text}
                            count={count}
                            open={open[which]}
                            onPress={() => setOpen((now) => ({ ...now, [which]: !now[which] }))}
                        />
                    ),
                },
                ...(open[which] ? lines(entries, which === "coming", repeating.length) : []),
                ...(open[which]
                    ? repeating.map(({ repeat, next }, index) => ({
                          key: `repeat:${repeat.id}`,
                          shown: (
                              <RepeatLine
                                  repeat={repeat}
                                  next={next}
                                  today={today}
                                  times={times}
                                  onPress={() => router.push(`/todo-repeat?id=${repeat.id}`)}
                                  {...placeOf(entries.length + index, count)}
                              />
                          ),
                      }))
                    : []),
            ];
        };
        return [
            { key: "heading:today", heading: t.todos.today, count: openCount(groups.today) },
            ...(groups.today.length
                ? lines(todays, false, moreToday ? 1 : 0)
                : [
                      {
                          key: "none",
                          shown: (
                              <CardRow first last style={{ paddingVertical: ROW_ABOVE }}>
                                  <ThemedText style={{ color: colors.textSecondary }}>
                                      {t.todos.noneToday}
                                  </ThemedText>
                              </CardRow>
                          ),
                      },
                  ]),
            ...(moreToday ? [more("today", groups.today.length, allToday)] : []),
            ...(earlier.length
                ? [
                      {
                          key: "heading:earlier",
                          heading: t.todos.earlier,
                          count: openCount(groups.earlier),
                      },
                      ...lines(earlier, true, longEarlier ? 1 : 0),
                      ...(longEarlier
                          ? [more("earlier", groups.earlier.length, open.earlier)]
                          : []),
                  ]
                : []),
            ...fold("coming", t.todos.coming),
            ...fold("done", t.todos.doneToday),
            { key: "repeating", shown: <RepeatingLink /> },
        ];
    }, [
        all,
        tags,
        repeats,
        tag,
        stays,
        open,
        setOpen,
        allToday,
        toggle,
        before,
        today,
        times,
        tick,
        acts,
        t,
        router,
    ]);

    const retry = () => (todos ? void todos.again() : retryData());
    const empty = ready ? (
        tag === "all" ? (
            <Message icon="checkmark.circle" title={t.todos.empty.title} body={t.todos.empty.body}>
                <RepeatingLink />
            </Message>
        ) : (
            <Message icon="line.3.horizontal.decrease" title={t.todos.noneWithTag}>
                <RepeatingLink />
            </Message>
        )
    ) : status === "loading" ? (
        <TaskSkeleton rows={5} screen />
    ) : (
        <Message
            icon="exclamationmark.circle"
            title={t.todos.failed.title}
            body={t.todos.failed.body}
        >
            <Button title={t.error.retry} onPress={retry} />
        </Message>
    );

    const filterBy = (key: TagFilter, title: string, color?: string): MenuItem => ({
        title,
        chosen: key === tag,
        run: () => setTag(key),
        // A menu of the system draws no chip: a tag has its symbol in its color.
        ...(color && { icon: "tag.fill", color }),
    });
    const items: MenuItem[] = tags.length
        ? [
              filterBy("all", t.todos.allTags),
              ...tags.map((one) => filterBy(one.id, one.name, tagColors(one).ground)),
              filterBy("none", t.todos.noTag),
          ]
        : [];
    return {
        ready,
        rows,
        empty,
        add: () =>
            router.push(
                typeof tag === "number" ? `/capture?kind=todo&tag=${tag}` : "/capture?kind=todo"
            ),
        refresh: () => todos?.refresh(),
        header: (
            <>
                {offline && asOf !== null ? (
                    <Line text={format(t.todos.offline, { time: times.moment(asOf, today) })} />
                ) : null}
                {tag === "all" ? null : (
                    <View style={{ paddingTop: spacing.sm }}>
                        <Chip
                            name={tagName}
                            tint={shownTag && tagColors(shownTag)}
                            back={t.todos.clearTag}
                            onClear={() => setTag("all")}
                        />
                    </View>
                )}
            </>
        ),
        menu: items.length ? (
            <Stack.Toolbar.View key="tags">
                <Menu
                    label={
                        tag !== "all" ? `${t.tasks.filter.open}, ${tagName}` : t.tasks.filter.open
                    }
                    items={items}
                    testPress="todo-filter"
                    style={{ width: MIN_TOUCH, height: MIN_TOUCH }}
                >
                    {(pressed) => (
                        <View
                            style={{
                                // Of its own: the bar gives it no room to fill.
                                width: MIN_TOUCH,
                                height: MIN_TOUCH,
                                alignItems: "center",
                                justifyContent: "center",
                                opacity: pressed ? 0.5 : 1,
                            }}
                        >
                            <SymbolView
                                name={
                                    tag !== "all"
                                        ? "line.3.horizontal.decrease.circle.fill"
                                        : "line.3.horizontal.decrease"
                                }
                                tintColor={colors.text}
                                // As large as the bar draws its own, which grow a little with the text.
                                size={large ? 33 : 27}
                            />
                        </View>
                    )}
                </Menu>
            </Stack.Toolbar.View>
        ) : null,
    };
}

/** The repeating to-dos, at the end of the list: not behind the filter. */
function RepeatingLink() {
    const t = useMessages();
    const router = useRouter();
    return (
        <View style={{ alignItems: "center", paddingTop: spacing.sm }}>
            <Button
                variant="link"
                title={t.todoSetup.repeating}
                icon={<SymbolView name="repeat" tintColor={colors.accentText} size={18} />}
                onPress={() => router.push("/todo-repeats")}
            />
        </View>
    );
}
