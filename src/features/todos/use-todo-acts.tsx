/** What can be done with a to-do besides ticking it: from a swipe, a held row or its sheet. */
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { Alert } from "react-native";

import { rowLeaves } from "@/components/moving-list";
import type { RowAction } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { offerUndo, tellDone } from "@/components/undo";
import { noonOf, useCaptureActions } from "@/features/capture/use-capture";
import { openScreen } from "@/features/links/open-address";
import { openDay } from "@/features/pick/day";
import { openPick } from "@/features/pick/pick";
import { type Messages, useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { colors, icons } from "@/theme";
import { plainText, readBody } from "@shared/body";
import { format } from "@shared/format";
import { todoAddress } from "@shared/links";
import { titleParts, titleText } from "@shared/todo-list";
import { plainNotes, sourceOf, type TodoSource } from "@shared/todo-notes";
import type { ShownTodo } from "@shared/todos";

import { tagOptions } from "./tag-chip";
import { type Tick, useTodoActions } from "./use-todos";

const NO_TAG = "none";
const NEW_TAG = "new";
const EDIT_TAGS = "edit";

/** On the server. Before that there is nothing that a link could lead to. */
const hasAddress = ({ id }: ShownTodo) => /^\d+$/.test(id);

/** Its symbol, and what a tap on it does. */
export const sourceKind = (t: Messages, { link }: TodoSource) =>
    link.screen === "task" && !link.commentId
        ? { icon: icons.task, action: t.todos.openTask }
        : { icon: "bubble.left" as const, action: t.todos.openMessage };

/**
 * Where a to-do came from, as a person reads it. The web writes "From DM" or "From GM" into the
 * to-do's notes, which mean nothing to somebody who does not know the short words.
 */
export const sourceName = (t: Messages, { from }: TodoSource) => {
    if (/^From (multi-user )?DM\b/.test(from)) return t.todos.fromChat;
    return /^From GM\b/.test(from) ? t.chat.source.group : from;
};

const inDays = (now: number, days: number) => {
    const day = new Date(now);
    day.setDate(day.getDate() + days);
    return dateOf(day.getTime());
};

export function useTodoActs() {
    const t = useMessages();
    const times = useTimes();
    const router = useRouter();
    const todos = useTodoActions();
    const capture = useCaptureActions();
    return useMemo(() => {
        const notKept = () => Alert.alert(t.todos.notChanged.title, t.todos.notChanged.notKept);

        const move = (todo: ShownTodo, day: string) => {
            if (!todos || day === todo.day) return;
            const before = todo.day;
            rowLeaves();
            todos.edit(todo.id, { day }).then(() => {
                const name = times.coming(noonOf(day), Date.now());
                offerUndo(format(t.todos.moved, { day: name }), () => {
                    rowLeaves();
                    todos.edit(todo.id, { day: before }).catch(notKept);
                });
            }, notKept);
        };
        return {
            tomorrow: (todo: ShownTodo) => move(todo, inDays(Date.now(), 1)),
            today: (todo: ShownTodo) => move(todo, inDays(Date.now(), 0)),
            another: (todo: ShownTodo) =>
                openDay(router, {
                    title: t.todos.day,
                    day: todo.day,
                    ahead: true,
                    onPick: (day) => day && move(todo, day),
                }),
            remind: (todo: ShownTodo) =>
                router.push(`/remind?todoId=${encodeURIComponent(todo.id)}`),

            tag(todo: ShownTodo) {
                const tags = todos?.get().tags ?? [];
                openPick(router, {
                    title: t.todos.tag,
                    options: [
                        ...tagOptions(tags, todo.tagId),
                        {
                            key: NO_TAG,
                            name: t.todos.noTag,
                            selected: todo.tagId === null,
                            shown: <ThemedText>{t.todos.noTag}</ThemedText>,
                        },
                        {
                            key: NEW_TAG,
                            name: t.todoSetup.tags.new,
                            selected: false,
                            shown: (
                                <ThemedText style={{ color: colors.accentText }}>
                                    {t.todoSetup.tags.new}
                                </ThemedText>
                            ),
                        },
                        // The tags are renamed and deleted where one is chosen.
                        ...(tags.length
                            ? [
                                  {
                                      key: EDIT_TAGS,
                                      name: t.todoSetup.editTags,
                                      selected: false,
                                      shown: (
                                          <ThemedText style={{ color: colors.accentText }}>
                                              {t.todoSetup.editTags}
                                          </ThemedText>
                                      ),
                                  },
                              ]
                            : []),
                    ],
                    onPick: (key) => {
                        if (key === EDIT_TAGS) {
                            router.push("/todo-tags");
                            return;
                        }
                        if (key === NEW_TAG) {
                            router.push(`/todo-tag?forTodo=${encodeURIComponent(todo.id)}`);
                            return;
                        }
                        void todos
                            ?.edit(todo.id, { tagId: key === NO_TAG ? null : Number(key) })
                            .catch(notKept);
                    },
                });
            },

            /** Its words go into quick capture, where the project is chosen. It stays as it is. */
            task(todo: ShownTodo) {
                if (!capture) return;
                const source = sourceOf(todo.notes);
                const own = source ? source.rest : todo.notes;
                const notes =
                    plainNotes(own) ??
                    plainText(readBody(own, t.chats.row.refs), t.chats.row.media);
                const links = titleParts(todo.title).flatMap(({ text, href }) =>
                    href && href !== text ? href : []
                );
                const text = [titleText(todo.title), notes, ...links].filter(Boolean).join("\n");
                const back = source && { href: source.href, from: source.from };
                capture.take({ kind: "task", text, project: null, source: back }).then(
                    () => router.push("/capture"),
                    () => Alert.alert(t.capture.title, t.capture.notKept)
                );
            },

            async copy(todo: ShownTodo) {
                await Clipboard.setStringAsync(todoAddress(todo.day, todo.id));
                haptics.success();
                tellDone(t.tasks.copied);
            },

            remove(todo: ShownTodo) {
                if (!todos) return;
                rowLeaves();
                todos.remove(todo.id).then((undo) => {
                    offerUndo(t.todos.deleted, () => {
                        rowLeaves();
                        undo().catch(notKept);
                    });
                }, notKept);
            },
        };
    }, [t, times, router, todos, capture]);
}

export type TodoActs = ReturnType<typeof useTodoActs>;

/** What a row offers. The swipes are the quick ones, and everything is in the menu too. */
export function todoActions(
    t: Messages,
    todo: ShownTodo,
    today: number,
    acts: TodoActs,
    onTick: Tick
): { leading: RowAction[]; trailing: RowAction[]; menu: RowAction[] } {
    const { done } = todo;
    const tick: RowAction = done
        ? {
              key: "reopen",
              title: t.swipe.reopen,
              icon: "arrow.uturn.backward",
              color: "accentText",
              run: () => onTick(todo, false, true),
          }
        : {
              key: "done",
              title: t.swipe.done,
              icon: icons.done,
              color: "ok",
              run: () => onTick(todo, true, true),
          };
    const isToday = todo.day === dateOf(today);
    // A part goes where the whole goes.
    const moves = done || todo.parentId !== null ? [] : ["next", "another"];
    const quick: RowAction = isToday
        ? {
              key: "tomorrow",
              title: t.todos.tomorrow,
              icon: "sunrise",
              color: "info",
              run: () => acts.tomorrow(todo),
          }
        : {
              key: "today",
              title: t.todos.today,
              icon: "sun.max",
              color: "info",
              run: () => acts.today(todo),
          };
    const another: RowAction = {
        key: "another",
        title: t.todos.anotherDay,
        icon: "calendar",
        color: "textSecondary",
        run: () => acts.another(todo),
    };
    const plain = { color: "textSecondary" } as const;
    const source = sourceOf(todo.notes);
    return {
        leading: [tick],
        trailing: moves.length ? [quick, another] : [],
        menu: [
            tick,
            ...(source
                ? [
                      {
                          ...plain,
                          key: "source",
                          title: sourceKind(t, source).action,
                          icon: sourceKind(t, source).icon,
                          run: () => openScreen(source.link),
                      },
                  ]
                : []),
            ...(moves.length
                ? [
                      { ...quick, title: isToday ? t.todos.toTomorrow : t.todos.toToday },
                      { ...another, title: t.todos.toDay },
                      {
                          ...plain,
                          key: "remind",
                          title: t.todos.remind,
                          icon: "bell" as const,
                          run: () => acts.remind(todo),
                      },
                      {
                          ...plain,
                          key: "tag",
                          title: t.todos.tag,
                          icon: "tag" as const,
                          run: () => acts.tag(todo),
                      },
                      {
                          ...plain,
                          key: "task",
                          title: t.todos.task,
                          icon: icons.task,
                          run: () => acts.task(todo),
                      },
                  ]
                : []),
            ...(hasAddress(todo)
                ? [
                      {
                          ...plain,
                          key: "copy",
                          title: t.tasks.copyLink,
                          icon: "link" as const,
                          run: () => void acts.copy(todo),
                      },
                  ]
                : []),
            {
                ...plain,
                key: "delete",
                title: t.capture.delete,
                icon: "trash",
                destructive: true,
                run: () => acts.remove(todo),
            },
        ],
    };
}
