/** What the "…" of a task page does with the task as a whole. */
import { useRouter } from "expo-router";
import { Alert } from "react-native";

import type { MenuItem } from "@/components/menu";
import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import type { TaskPage } from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

export function useTaskActions(task: TaskPage["task"] | undefined): MenuItem[] {
    const t = useMessages();
    const tasks = useTasks();
    const router = useRouter();

    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    const remove = () => {
        if (!tasks || !task) return;
        if (tasks.isOffline()) return say("offline");
        choose(
            t.tasks.deleteTitle,
            [
                {
                    title: t.tasks.deleteTask,
                    destructive: true,
                    run: () =>
                        void tasks.remove(task.id).then(
                            () => {
                                haptics.success();
                                router.back();
                            },
                            (error: unknown) => say(whyNot(error))
                        ),
                },
            ],
            t.chat.cancel
        );
    };
    useTestPress("task-delete", task ? remove : null);

    if (!task) return [];
    return [
        // The same as on the website: a finished task stays, and a milestone is another thing.
        ...(task.isMilestone || task.status === "Closed"
            ? []
            : [{ title: t.tasks.deleteTask, icon: "trash", destructive: true, run: remove }]),
    ];
}
