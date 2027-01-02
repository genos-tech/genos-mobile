/** What a swipe of a task does: close it or open it again, and choose the day it is due. */
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Alert } from "react-native";

import { rowLeaves } from "@/components/moving-list";
import type { RowAction } from "@/components/swipe";
import { offerUndo } from "@/components/undo";
import { openDay } from "@/features/pick/day";
import { type Messages, useMessages } from "@/i18n";
import { icons } from "@/theme";
import { format } from "@shared/format";
import type { TaskChange, TaskRow } from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

export type TaskAct = "close" | "reopen" | "due";

export const isFinished = (row: TaskRow) => row.status === "Closed" || row.status === "Rejected";

export function useTaskAct(): (row: TaskRow, act: TaskAct) => void {
    const t = useMessages();
    const tasks = useTasks();
    const router = useRouter();
    return useCallback(
        (row, act) => {
            const say = (why: "offline" | "refused" | "failed") =>
                Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
            if (!tasks || tasks.isOffline()) return say("offline");
            const save = (change: TaskChange) =>
                tasks.change(row.id, change).then(
                    () => true,
                    (error: unknown) => {
                        say(whyNot(error));
                        return false;
                    }
                );
            if (act === "due") {
                return openDay(router, {
                    title: t.tasks.due,
                    day: row.due,
                    none: t.tasks.groups.none,
                    onPick: (due) => void save({ due }),
                });
            }
            const before = { status: row.status, customStatus: row.customStatus ?? null };
            // The project's own first word for it, where it has several.
            const status = act === "close" ? ("Closed" as const) : ("Open" as const);
            // Closing says what ticking a to-do says.
            const said =
                act === "close"
                    ? format(t.todos.done, { title: row.title })
                    : format(t.swipe.reopened, { task: row.displayId });
            rowLeaves();
            void save({ status: { status, customStatus: null } }).then((saved) => {
                if (!saved) return;
                offerUndo(said, () => {
                    rowLeaves();
                    // Its own word may be turned off in the project by now: then the plain one.
                    const plain = { ...before, customStatus: null };
                    tasks
                        .change(row.id, { status: before })
                        .catch((error: unknown) => {
                            if (before.customStatus === null || whyNot(error) !== "refused")
                                throw error;
                            return tasks.change(row.id, { status: plain });
                        })
                        .catch((error: unknown) => say(whyNot(error)));
                });
            });
        },
        [t, tasks, router]
    );
}

export function taskSwipe(
    t: Messages,
    row: TaskRow,
    act: (what: TaskAct) => void
): { leading: RowAction[]; trailing: RowAction[] } {
    const finished = isFinished(row);
    return {
        // Not a milestone: that would finish everything under it with one swipe.
        leading: row.isMilestone
            ? []
            : [
                  finished
                      ? {
                            key: "reopen",
                            title: t.swipe.reopen,
                            icon: "arrow.uturn.backward",
                            color: "accentText",
                            run: () => act("reopen"),
                        }
                      : {
                            key: "close",
                            title: t.swipe.close,
                            icon: icons.done,
                            color: "ok",
                            run: () => act("close"),
                        },
              ],
        trailing: [
            {
                key: "due",
                title: t.swipe.due,
                icon: "calendar",
                color: "info",
                run: () => act("due"),
            },
        ],
    };
}
