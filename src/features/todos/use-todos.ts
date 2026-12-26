import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { rowLeaves } from "@/components/moving-list";
import { offerUndo } from "@/components/undo";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useToday } from "@/platform/use-today";
import { format } from "@shared/format";
import { titleText } from "@shared/todo-list";
import type { ShownTodo, Todos, TodosState } from "@shared/todos";

const never = () => () => {};
const NOT_YET: TodosState = {
    status: "loading",
    todos: [],
    tags: [],
    repeats: [],
    asOf: null,
    offline: false,
    putBack: null,
};
const NOT_OPENED: TodosState = { ...NOT_YET, status: "failed" };
const NONE: ReadonlySet<string> = new Set();
/** After the last tick. Were a row to leave at once, the next tap would hit another one. */
export const STAYS_MS = 1_500;

export function useTodoActions(): Todos | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.todos : null;
}

/** The list. With `front` it is kept up to date while its screen is in front. */
export function useTodos(front: boolean): TodosState {
    const failed = useDataState().status === "failed";
    const todos = useTodoActions();
    // On a new day it is asked for again: a repeating one may be due.
    const today = useToday();
    useFocusEffect(
        useCallback(() => {
            void today;
            return front ? todos?.watch() : undefined;
        }, [todos, front, today])
    );
    return useSyncExternalStore(
        todos?.subscribe ?? never,
        () => todos?.get() ?? (failed ? NOT_OPENED : NOT_YET)
    );
}

/** Says once that the server did not take a change, and that it was put back. */
export function usePutBack(title: string | null): void {
    const t = useMessages().todos;
    const todos = useTodoActions();
    useEffect(() => {
        if (title === null) return;
        todos?.clearPutBack();
        Alert.alert(
            t.notChanged.title,
            format(t.notChanged.body, { title: titleText(title) || t.untitled })
        );
    }, [title, todos, t]);
}

/** `felt`: the finger has felt something already, such as with a swipe. */
export type Tick = (todo: ShownTodo, done: boolean, felt?: boolean) => void;

/** Ticking, and those that keep their place for a moment after it. */
export function useTick(): { tick: Tick; stays: ReadonlySet<string> } {
    const t = useMessages().todos;
    const todos = useTodoActions();
    const [stays, setStays] = useState(NONE);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    const tick = useCallback<Tick>(
        (todo, done, felt = false) => {
            if (!todos) return;
            const notKept = () => Alert.alert(t.notChanged.title, t.notChanged.notKept);
            if (done) {
                if (!felt) haptics.success();
                setStays((now) => new Set(now).add(todo.key));
                clearTimeout(timer.current);
                timer.current = setTimeout(() => {
                    rowLeaves();
                    setStays(NONE);
                }, STAYS_MS);
            } else {
                if (!felt) haptics.selection();
                rowLeaves();
            }
            todos.tick(todo.id, done).then((undo) => {
                if (!done) return;
                const title = titleText(todo.title) || t.untitled;
                offerUndo(format(t.done, { title }), () => {
                    rowLeaves();
                    undo().catch(notKept);
                });
            }, notKept);
        },
        [todos, t]
    );
    return { tick, stays };
}
