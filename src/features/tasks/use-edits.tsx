/** Changing a task: each choice is shown at once and saved. When that fails, it says so. */
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { Avatar } from "@/components/avatar";
import type { MenuItem } from "@/components/menu";
import { Named } from "@/features/pick/option";
import { openDay } from "@/features/pick/day";
import { openPick, type PickOption } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, useIconScale } from "@/theme";
import { ApiError } from "@shared/api";
import { statusChoices, urgency } from "@shared/task-list";
import { EFFORTS, PRIORITIES, type TaskChange, type TaskPage } from "@shared/task-server";

import { effortColor, effortName, priorityName, prioritySymbol, STATUS, tintOf } from "./status";
import { useOffline, useTasks } from "./use-tasks";

/** Which words fit: without a connection, a no from Genos, or no answer. */
export function whyNot(error: unknown): "offline" | "refused" | "failed" {
    if (!(error instanceof ApiError)) return "failed";
    if (error.kind === "offline") return "offline";
    return ["forbidden", "not-found", "rejected"].includes(error.kind) ? "refused" : "failed";
}

export function useEdits(page: Pick<TaskPage, "task" | "statuses">) {
    const t = useMessages();
    const tasks = useTasks();
    const offline = useOffline();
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

    /** For a menu at the row. The one that is set is ticked, and choosing it changes nothing. */
    const statusItems: MenuItem[] = statusChoices(task, statuses).map(
        ({ name, status, customStatus, current, own }) => ({
            title: name,
            icon: STATUS[status].icon as string,
            color: tintOf(own) ?? colors[STATUS[status].color],
            chosen: current,
            run: () => {
                if (!current) save({ status: { status, customStatus } });
            },
        })
    );
    const priorityItems: MenuItem[] = PRIORITIES.map((one) => {
        // By its level: an older name of one is the same.
        const chosen = urgency(one) === urgency(task.priority);
        return {
            title: priorityName(one, t),
            ...prioritySymbol(one),
            chosen,
            run: () => {
                if (!chosen) save({ priority: one });
            },
        };
    });
    const effortItems: MenuItem[] = EFFORTS.map((one) => {
        const chosen = one.toLowerCase() === task.effort?.toLowerCase();
        return {
            title: effortName(one, t),
            icon: "circle.fill",
            color: effortColor(one),
            chosen,
            run: () => {
                if (!chosen) save({ effort: one });
            },
        };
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
                    <Named
                        mark={
                            <Avatar name={person.name} size={28 * scale} userId={person.userId} />
                        }
                        name={name}
                    />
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
        /** Without a connection the menus do not open: a tap says why. */
        offline,
        sayOffline: () => say("offline"),
        statusItems,
        priorityItems,
        effortItems,
        // A milestone is worked on by all who have a task in it.
        assignee:
            task.isMilestone || task.projectId === null
                ? undefined
                : () => void (isOnline() && assignee()),
        asking,
        canEdit: isOnline,
        title: async (title: string) => {
            haptics.selection();
            try {
                await tasks?.change(task.id, { title });
            } catch (error) {
                say(whyNot(error));
                throw error;
            }
        },
        due: () => isOnline() && due(),
    };
}
