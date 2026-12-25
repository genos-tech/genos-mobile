import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { Alert } from "react-native";

import { useMessages } from "@/i18n";
import type { TaskPage } from "@shared/task-server";

import { useTasks } from "./use-tasks";

/** The editor saves by itself: a save that left just before "back" may still be on its way. */
export const ASK_AGAIN_MS = 3_000;

/**
 * Opens the editor of the description, of a task or a milestone. Null for one without a project,
 * which has no such page.
 */
export function useEditDescription({ id, projectId }: TaskPage["task"]): (() => void) | null {
    const t = useMessages();
    const tasks = useTasks();
    const opened = useRef(false);
    // Coming back asks for the task at once (`usePage`), and here once more.
    useFocusEffect(
        useCallback(() => {
            if (!opened.current) return;
            opened.current = false;
            const timer = setTimeout(() => void tasks?.refresh(`task:${id}`), ASK_AGAIN_MS);
            return () => clearTimeout(timer);
        }, [tasks, id])
    );
    if (projectId === null) return null;
    return () => {
        // The editor is a page of the web app: without a connection it would only fail.
        if (!tasks || tasks.isOffline()) {
            Alert.alert(t.tasks.editOffline.title, t.tasks.editOffline.body);
            return;
        }
        opened.current = true;
        // Not `push`: a second quick tap must not open it twice.
        router.navigate(`/task/${encodeURIComponent(id)}/description?projectId=${projectId}`);
    };
}
