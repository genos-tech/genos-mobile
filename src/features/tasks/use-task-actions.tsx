/** What the "…" of a task page does with the task as a whole, and what it shows of that. */
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert } from "react-native";

import type { MenuItem } from "@/components/menu";
import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import type { TaskPage } from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useOffline, useTasks } from "./use-tasks";

export function useTaskActions(task: TaskPage["task"] | undefined) {
    const t = useMessages();
    const tasks = useTasks();
    const router = useRouter();
    const offline = useOffline();
    const focused = useIsFocused();
    const id = task?.id;
    /** Undefined until the server has said. */
    const [muted, setMuted] = useState<boolean>();
    // Asked again when the page is back in front.
    useEffect(() => {
        if (!tasks || offline || !focused || !id) return;
        let here = true;
        void tasks
            .ask((server) => server.muted(id))
            .then((found) => here && setMuted(found))
            .catch(() => {});
        return () => {
            here = false;
        };
    }, [tasks, offline, focused, id]);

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

    const mute = (on: boolean) => {
        if (!tasks || !task) return;
        haptics.selection();
        const before = muted;
        setMuted(on);
        tasks
            .ask((server) => server.mute(task.id, on, task.title))
            .catch((error: unknown) => {
                setMuted(before);
                say(whyNot(error));
            });
    };

    if (!task) return { items: [], rows: [] };
    /** A field of the page, only while there is something to say. */
    const rows = muted
        ? [
              {
                  name: t.tasks.notifications,
                  value: t.tasks.muted,
                  icon: "bell.slash" as const,
                  choose: () => mute(false),
              },
          ]
        : [];
    const items: MenuItem[] = [
        ...(muted === undefined
            ? []
            : [
                  {
                      title: muted ? t.tasks.unmute : t.tasks.mute,
                      icon: muted ? "bell" : "bell.slash",
                      run: () => mute(!muted),
                  },
              ]),
        // The same as on the website: a finished task stays, and a milestone is another thing.
        ...(task.isMilestone || task.status === "Closed"
            ? []
            : [{ title: t.tasks.deleteTask, icon: "trash", destructive: true, run: remove }]),
    ];
    return { items, rows };
}
