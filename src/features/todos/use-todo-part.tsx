/** The to-dos as a part of the Tasks tab: its rows, what stands there without any, its filter. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ReactElement, useMemo } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { rowLeaves } from "@/components/moving-list";
import { Menu, type MenuItem } from "@/components/menu";
import { Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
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

/** Of what is left from earlier days: old ones must not push the rest out of reach. */
const FIRST = 10;
const ROW_ABOVE = 11;

export interface TodoPart {
    ready: boolean;
    rows: ListRow[];
    /** What stands there when there are no rows. */
    empty: ReactElement;
    /** Above the rows. */
    header: ReactElement;
    /** For the bar: the filter by tag, and the ways to the tags and the repeating ones. */
    menu: ReactElement;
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
    usePutBack(putBack);
    const ready = status === "ready" || all.length > 0;
    useTestPress(
        "todo-folds",
        ready ? () => setOpen({ coming: true, done: true, earlier: true }) : null
    );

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
        const lines = (entries: TodoEntry[], showDay: boolean, more = 0): ListRow[] => {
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
        const earlier = open.earlier ? groups.earlier : groups.earlier.slice(0, FIRST);
        const left = groups.earlier.length - earlier.length;
        const fold = (which: "coming" | "done", text: string): ListRow[] => {
            const entries = groups[which];
            const others = which === "coming" ? again : [];
            const count = entries.length + others.length;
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
                ...(open[which] ? lines(entries, which === "coming", others.length) : []),
                ...(open[which]
                    ? others.map(({ repeat, next }, index) => ({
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
                ? lines(groups.today, false)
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
            ...(earlier.length
                ? [
                      {
                          key: "heading:earlier",
                          heading: t.todos.earlier,
                          count: openCount(groups.earlier),
                      },
                      ...lines(earlier, true, left ? 1 : 0),
                  ]
                : []),
            ...(left
                ? [
                      {
                          key: "more",
                          shown: (
                              <CardRow
                                  first={false}
                                  last
                                  onPress={() => {
                                      rowLeaves();
                                      setOpen((now) => ({ ...now, earlier: true }));
                                  }}
                                  style={{ paddingVertical: ROW_ABOVE }}
                              >
                                  <ThemedText style={{ color: colors.accentText }}>
                                      {format(t.todos.showAll, { count: groups.earlier.length })}
                                  </ThemedText>
                              </CardRow>
                          ),
                      },
                  ]
                : []),
            ...fold("coming", t.todos.coming),
            ...fold("done", t.todos.doneToday),
        ];
    }, [all, tags, repeats, tag, stays, open, setOpen, today, times, tick, acts, t, router]);

    const retry = () => (todos ? void todos.again() : retryData());
    const empty = ready ? (
        tag === "all" ? (
            <Message
                icon="checkmark.circle"
                title={t.todos.empty.title}
                body={t.todos.empty.body}
            />
        ) : (
            <Message icon="line.3.horizontal.decrease" title={t.todos.noneWithTag} />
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
    const items: MenuItem[] = [
        ...(tags.length
            ? [
                  filterBy("all", t.todos.allTags),
                  ...tags.map((one) => filterBy(one.id, one.name, tagColors(one).ground)),
                  filterBy("none", t.todos.noTag),
              ]
            : []),
        {
            title: t.todoSetup.editTags,
            icon: "tag",
            apart: true,
            run: () => router.push("/todo-tags"),
        },
        {
            title: t.todoSetup.repeating,
            icon: "repeat",
            run: () => router.push("/todo-repeats"),
        },
    ];
    return {
        ready,
        rows,
        empty,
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
        menu: (
            <Stack.Toolbar.View key="tags">
                <Menu
                    label={
                        tag !== "all"
                            ? `${t.tasks.filter.open}, ${tagName}`
                            : tags.length
                              ? t.tasks.filter.open
                              : t.todoSetup.more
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
                                        : tags.length
                                          ? "line.3.horizontal.decrease"
                                          : "tag"
                                }
                                tintColor={colors.text}
                                // As large as the bar draws its own, which grow a little with the text.
                                size={large ? 33 : 27}
                            />
                        </View>
                    )}
                </Menu>
            </Stack.Toolbar.View>
        ),
    };
}
