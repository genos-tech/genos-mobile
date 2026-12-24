/** Changing a task: each choice is shown at once and saved. When that fails, it says so. */
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { ApiError } from "@shared/api";
import { statusChoices } from "@shared/task-list";
import { PRIORITIES, type TaskChange, type TaskPage } from "@shared/task-server";

import { priorityName } from "./status";
import { useTasks } from "./use-tasks";

/** Which words fit: without a connection, a no from Genos, or no answer. */
export function whyNot(error: unknown): "offline" | "refused" | "failed" {
    if (!(error instanceof ApiError)) return "failed";
    if (error.kind === "offline") return "offline";
    return ["forbidden", "not-found", "rejected"].includes(error.kind) ? "refused" : "failed";
}

export function useEdits(page: Pick<TaskPage, "task" | "statuses">) {
    const t = useMessages();
    const tasks = useTasks();
    const { task, statuses } = page;
    /** The people of the project are asked for. */
    const [asking, setAsking] = useState(false);
    const [calendar, setCalendar] = useState(false);
    const focused = useIsFocused();
    /** A screen that another one came over is still there, but nobody sees whose choice it is. */
    const inFront = useRef(focused);
    useEffect(() => {
        inFront.current = focused;
        return () => {
            inFront.current = false;
        };
    }, [focused]);

    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    const save = (change: TaskChange) => {
        haptics.selection();
        tasks?.change(task.id, change).catch((error: unknown) => say(whyNot(error)));
    };
    /** Nobody should choose first and hear then that it cannot be saved. */
    const isOnline = () => {
        const online = !!tasks && !tasks.isOffline();
        if (!online) say("offline");
        return online;
    };

    const status = () =>
        choose(
            t.tasks.status,
            statusChoices(task, statuses).map(({ name, ...status }) => ({
                title: name,
                run: () => save({ status }),
            })),
            t.chat.cancel
        );
    const priority = () =>
        choose(
            t.tasks.priority,
            PRIORITIES.filter((one) => one !== task.priority).map((one) => ({
                title: priorityName(one, t),
                run: () => save({ priority: one }),
            })),
            t.chat.cancel
        );
    const assignee = async () => {
        if (!tasks || task.projectId === null) return;
        setAsking(true);
        const people = await tasks.people(task.projectId);
        setAsking(false);
        if (!inFront.current) return;
        if (!people) return say(tasks.isOffline() ? "offline" : "failed");
        choose(
            t.tasks.assignee,
            people
                .filter(({ userId }) => userId !== task.assignee?.userId)
                .map((person) => ({
                    title: person.userId === tasks.me ? t.capture.person.me : person.name,
                    run: () => save({ assignee: person }),
                })),
            t.chat.cancel
        );
    };

    return {
        status: () => isOnline() && status(),
        priority: () => isOnline() && priority(),
        // A milestone is worked on by all who have a task in it.
        assignee:
            task.isMilestone || task.projectId === null
                ? undefined
                : () => isOnline() && void assignee(),
        asking,
        due: () => (calendar ? setCalendar(false) : isOnline() && setCalendar(true)),
        calendar,
        saveDue: (due: string | null) => save({ due }),
    };
}
