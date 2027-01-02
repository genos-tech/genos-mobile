/** Opens the sheet of how a task repeats, where the server offers that. */
import { useRouter } from "expo-router";

import type { TaskPage } from "@shared/task-server";

import { useEdits } from "./use-edits";

export function useOpenRepeat(
    task: TaskPage["task"],
    edit: Pick<ReturnType<typeof useEdits>, "offline" | "sayOffline">
): (() => void) | null {
    const router = useRouter();
    // Without the key the server does not offer it, and a milestone does not repeat.
    if (task.repeat === undefined || task.isMilestone || task.projectId === null) return null;
    return () =>
        edit.offline
            ? edit.sayOffline()
            : router.push({ pathname: "/task-repeat", params: { id: task.id } });
}
