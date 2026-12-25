/** Changing a task: each choice is shown at once and saved. When that fails, it says so. */
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { Avatar } from "@/components/avatar";
import { Named } from "@/features/pick/option";
import { openDay } from "@/features/pick/day";
import { openPick, type PickOption } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useIconScale } from "@/theme";
import { ApiError } from "@shared/api";
import { statusChoices, urgency } from "@shared/task-list";
import { EFFORTS, PRIORITIES, type TaskChange, type TaskPage } from "@shared/task-server";

import { EffortChip, effortName, PriorityBars, priorityName, StatusChip, tintOf } from "./status";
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
    const router = useRouter();
    const scale = useIconScale();
    const { task, statuses } = page;
    /** The people of the project are asked for. */
    const [asking, setAsking] = useState(false);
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

    const status = () => {
        const choices = statusChoices(task, statuses);
        openPick(router, {
            title: t.tasks.status,
            options: choices.map(({ name, status, current, own }, index) => ({
                key: String(index),
                name,
                selected: current,
                shown: <StatusChip status={status} name={name} tint={tintOf(own)} />,
            })),
            onPick: (key) => {
                const { status, customStatus } = choices[Number(key)]!;
                save({ status: { status, customStatus } });
            },
        });
    };
    const priority = () =>
        openPick(router, {
            title: t.tasks.priority,
            options: PRIORITIES.map((one) => ({
                key: one,
                name: priorityName(one, t),
                // By its level: an older name of one is the same.
                selected: urgency(one) === urgency(task.priority),
                shown: (
                    <Named
                        mark={<PriorityBars priority={one} scale={1.25 * scale} />}
                        name={priorityName(one, t)}
                    />
                ),
            })),
            onPick: (key) => save({ priority: key }),
        });
    const effort = () =>
        openPick(router, {
            title: t.tasks.effort,
            options: EFFORTS.map((one) => ({
                key: one,
                name: effortName(one, t),
                selected: one.toLowerCase() === task.effort?.toLowerCase(),
                shown: <EffortChip effort={one} name={effortName(one, t)} />,
            })),
            onPick: (key) => save({ effort: key }),
        });
    const assignee = async () => {
        if (!tasks || task.projectId === null) return;
        setAsking(true);
        const people = await tasks.people(task.projectId);
        setAsking(false);
        if (!inFront.current) return;
        if (!people) return say(tasks.isOffline() ? "offline" : "failed");
        const options: PickOption[] = people.map((person) => {
            const name = person.userId === tasks.me ? t.capture.person.me : person.name;
            return {
                key: person.userId,
                name,
                selected: person.userId === task.assignee?.userId,
                shown: (
                    <Named mark={<Avatar name={person.name} size={28 * scale} />} name={name} />
                ),
            };
        });
        openPick(router, {
            title: t.tasks.assignee,
            search: t.newChat.search,
            options,
            onPick: (key) => {
                const person = people.find((one) => one.userId === key);
                if (person) save({ assignee: person });
            },
        });
    };

    const due = () =>
        openDay(router, {
            title: t.tasks.due,
            day: task.due,
            none: t.tasks.groups.none,
            onPick: (due) => save({ due }),
        });

    return {
        status: () => isOnline() && status(),
        priority: () => isOnline() && priority(),
        effort: () => isOnline() && effort(),
        // A milestone is worked on by all who have a task in it.
        assignee:
            task.isMilestone || task.projectId === null
                ? undefined
                : () => void (isOnline() && assignee()),
        asking,
        due: () => isOnline() && due(),
    };
}
