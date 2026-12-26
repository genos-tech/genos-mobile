/** The to-dos as a part of the Tasks tab: its rows, what stands there without any, its filter. */
import { Stack } from "expo-router";
import { type ReactElement, useMemo, useState } from "react";

import { Button } from "@/components/button";
import { rowLeaves } from "@/components/moving-list";
import { Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { retryData } from "@/features/data/data";
import { Chip } from "@/features/tasks/filter";
import { Line, type ListRow } from "@/features/tasks/task-list";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useMessages } from "@/i18n";
import { dateOf, daysBetween, useTimes } from "@/i18n/time";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors } from "@/theme";
import { format } from "@shared/format";
import { nextDue } from "@shared/repeats";
import { arrange, openCount, type TagFilter, titleText, type TodoEntry } from "@shared/todo-list";
import { plain } from "@shared/search";

import { Fold } from "./fold";
import { RepeatLine, TodoLine } from "./todo-line";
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
    /** For the bar. Null when there is nothing to choose from. */
    menu: ReactElement | null;
    refresh: () => Promise<unknown> | void;
}

/** `front`: it is the part that is shown. `query`: only those with these words, all in one. */
export function useTodoPart(front: boolean, query: string): TodoPart {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const todos = useTodoActions();
    const {
        status,
        todos: all,
        tags,
        repeats,
        asOf,
        offline,
        putBack,
    } = useTodos(front || query !== "");
    const { tick, stays } = useTick();
    const acts = useTodoActs();
    const [chosen, setTag] = useState<TagFilter>("all");
    const [open, setOpen] = useState({ coming: false, done: false, earlier: false });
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
        if (query) {
            const words = plain(query).split(/\s+/);
            const found = all.filter(({ done, title, key }) => {
                const where = plain(titleText(title));
                return (!done || stays.has(key)) && words.every((word) => where.includes(word));
            });
            // Each stands for itself here, also a part of another one.
            return lines(
                found.map((todo) => ({ todo, parts: [] })),
                true
            );
        }
        const groups = arrange(all, { ...options, tag, stays });
        const again = repeats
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
    }, [all, tags, repeats, query, tag, stays, open, today, times, tick, acts, t]);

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

    const choices: { key: TagFilter; name: string }[] = [
        { key: "all", name: t.todos.allTags },
        ...tags.map(({ id, name }) => ({ key: id, name })),
        { key: "none", name: t.todos.noTag },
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
                    <Chip name={tagName} back={t.todos.clearTag} onClear={() => setTag("all")} />
                )}
            </>
        ),
        menu: tags.length ? (
            <Stack.Toolbar.Menu
                key="tags"
                icon={
                    tag === "all"
                        ? "line.3.horizontal.decrease"
                        : "line.3.horizontal.decrease.circle.fill"
                }
                accessibilityLabel={
                    tag === "all" ? t.tasks.filter.open : `${t.tasks.filter.open}, ${tagName}`
                }
            >
                {choices.map(({ key, name }) => (
                    <Stack.Toolbar.MenuAction
                        key={key}
                        isOn={key === tag}
                        onPress={() => setTag(key)}
                    >
                        {name}
                    </Stack.Toolbar.MenuAction>
                ))}
            </Stack.Toolbar.Menu>
        ) : null,
    };
}
