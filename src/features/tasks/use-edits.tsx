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
import { assignable } from "@shared/assignees";
import { statusChoices, urgency } from "@shared/task-list";
import { EFFORTS, PRIORITIES, type TaskChange, type TaskPage } from "@shared/task-server";

import { TagChip } from "./tag-chip";
import { effortColor, effortName, priorityName, prioritySymbol, STATUS, tintOf } from "./status";
import { useOutsiders } from "./use-outsiders";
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
    /** What of the project is asked for. */
    const [asking, setAsking] = useState<"assignee" | "tags" | "collaborators" | null>(null);
    const focused = useIsFocused();
    const outsiders = useOutsiders(tasks?.me ?? "");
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
    const assignee = async (pickOutsider = false) => {
        if (!tasks || task.projectId === null) return;
        const projectId = task.projectId;
        setAsking("assignee");
        const [people, { project, team }] = await Promise.all([
            tasks.people(projectId),
            outsiders.read(projectId),
        ]);
        setAsking(null);
        if (!inFront.current) return;
        if (!people) return say(tasks.isOffline() ? "offline" : "failed");
        const { inside, outside } = assignable(project, team, people, tasks.me ?? "");
        const option = (person: (typeof inside)[number], note?: string): PickOption => {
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
                        note={note}
                    />
                ),
            };
        };
        const choose = (key: string) => {
            const member = inside.find((one) => one.userId === key);
            if (member) return save({ assignee: member });
            const person = outside.find((one) => one.userId === key);
            if (person && project) {
                outsiders.ask(projectId, project, person, () => save({ assignee: person }));
            }
        };
        // The simulator check asks about the first outsider without a finger in the sheet.
        if (pickOutsider) return outside[0] && choose(outside[0].userId);
        openPick(router, {
            title: t.tasks.assignee,
            search: t.newChat.search,
            options: [
                ...inside.map((person) => option(person)),
                ...outside.map((person, index) => ({
                    ...option(person, t.outsider.mark),
                    startsPart: index === 0,
                })),
            ],
            onPick: choose,
        });
    };

    const tags = async () => {
        if (!tasks || task.projectId === null) return;
        setAsking("tags");
        const known = await tasks.tags(task.projectId);
        setAsking(null);
        if (!inFront.current) return;
        if (!known) return say(tasks.isOffline() ? "offline" : "failed");
        const on = new Map((task.tags ?? []).map((tag) => [tag.name, tag]));
        // Also one the project no longer has: it can still be taken off.
        const all = [
            ...new Map([...known.map((tag) => [tag.name, tag] as const), ...on]).values(),
        ];
        openPick(router, {
            title: t.tasks.tags,
            search: t.tasks.searchTags,
            none: t.tasks.noTags,
            multiple: true,
            options: all.map((tag) => ({
                key: tag.name,
                name: tag.name,
                selected: on.has(tag.name),
                shown: <TagChip tag={tag} />,
            })),
            onPick: (key) => {
                const tagsWas = all.filter((tag) => on.has(tag.name));
                if (!on.delete(key)) on.set(key, all.find((tag) => tag.name === key)!);
                save({ tags: all.filter((tag) => on.has(tag.name)), tagsWas });
            },
        });
    };

    const collaborators = async () => {
        if (!tasks || task.projectId === null) return;
        setAsking("collaborators");
        const people = await tasks.people(task.projectId);
        setAsking(null);
        if (!inFront.current) return;
        if (!people) return say(tasks.isOffline() ? "offline" : "failed");
        const on = new Map((task.collaborators ?? []).map((one) => [one.userId, one]));
        const all = [
            ...new Map([...people, ...on.values()].map((one) => [one.userId, one])).values(),
        ];
        openPick(router, {
            title: t.tasks.collaborators,
            search: t.newChat.search,
            multiple: true,
            options: all.map((person) => {
                const name = person.userId === tasks.me ? t.capture.person.me : person.name;
                return {
                    key: person.userId,
                    name,
                    selected: on.has(person.userId),
                    shown: (
                        <Named
                            mark={
                                <Avatar
                                    name={person.name}
                                    size={28 * scale}
                                    userId={person.userId}
                                />
                            }
                            name={name}
                        />
                    ),
                };
            }),
            onPick: (key) => {
                const collaboratorsWas = all.filter((one) => on.has(one.userId));
                if (!on.delete(key)) on.set(key, all.find((one) => one.userId === key)!);
                save({
                    collaborators: all.filter((one) => on.has(one.userId)),
                    collaboratorsWas,
                });
            },
        });
    };

    const start = () =>
        openDay(router, {
            title: t.tasks.start,
            day: task.start ?? null,
            none: t.tasks.nothing,
            onPick: (start) => save({ start }),
        });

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
        /** For the simulator check only. */
        assignOutsider:
            task.isMilestone || task.projectId === null ? undefined : () => assignee(true),
        asking,
        tags: task.tags && task.projectId !== null ? () => void (isOnline() && tags()) : undefined,
        canEdit: isOnline,
        addSubTask: async (title: string, correlationId: string) => {
            try {
                if (!tasks || task.projectId === null) throw new Error("no project");
                await tasks.addSubTask(task.id, task.projectId, title, correlationId);
                haptics.success();
            } catch (error) {
                // At the plan's limit, the words a new task gets from quick capture.
                if (error instanceof ApiError && error.limitReached) {
                    Alert.alert(t.tasks.plan.notCreated, t.capture.limit);
                } else say(whyNot(error));
                throw error;
            }
        },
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
        start: () => isOnline() && start(),
        collaborators:
            task.collaborators && task.projectId !== null
                ? () => void (isOnline() && collaborators())
                : undefined,
    };
}
