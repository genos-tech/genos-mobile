/** The tab: the to-dos, the person's own tasks and the projects. */
import { statusWord } from "./status";
import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo } from "react";
import { View } from "react-native";

import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { useShowAll } from "@/components/show-more-row";
import { Segments } from "@/components/segments";
import { TodayCalendar, useCalendarRefresh } from "@/features/calendar/today-calendar";
import { useChoice } from "@/features/choices/choices";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useTodoPart } from "@/features/todos/use-todo-part";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { icons, spacing } from "@/theme";
import { TeamName } from "@/features/teams/team-name";
import type { Project } from "@shared/projects";
import { byDay, matches } from "@shared/task-list";

import { FilterChip, filterMenu, MY_FILTERS } from "./filter";
import { Failed, group, type ListRow, OfflineLine, TaskList, useRetry } from "./task-list";
import { TaskSkeleton } from "./task-skeleton";
import { type Part, usePart } from "./use-part";
import { usePage, useTasks } from "./use-tasks";

const projectRows = (projects: Project[]): ListRow[] =>
    projects.map((project, index) => ({
        key: `project:${project.id}`,
        project,
        ...placeOf(index, projects.length),
    }));

export function TasksScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const router = useRouter();
    const today = useToday();
    const tasks = useTasks();
    const [part, setPart] = usePart();
    const [filter, setFilter] = useChoice("myTasks");
    const { isOpen, toggle } = useShowAll();
    const isTodo = part === "todo";
    const todo = useTodoPart(isTodo);
    const refreshCalendar = useCalendarRefresh();
    const mine = usePage(isTodo ? null : "mine");
    const projects = usePage(part === "projects" ? "projects" : null);
    const page = part === "projects" ? projects : mine;
    const retry = useRetry(isTodo ? "mine" : part);
    const ready = isTodo ? todo.ready : page.status === "ready";

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useTestPress("projects", ready ? () => setPart("projects") : null);

    const sorted = useMemo(
        () => [...(projects.value ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
        [projects.value]
    );
    const rows = useMemo((): ListRow[] => {
        if (isTodo) return todo.rows;
        if (part === "projects") return projectRows(sorted);
        const shown = (mine.value ?? []).filter((row) => matches(row, filter, ""));
        const groups = byDay(shown, today);
        return groups.flatMap(({ key, rows: some }) => {
            const section = `mine:${key}`;
            return group(
                key,
                t.tasks.groups[key],
                some,
                (row) => ({ status: statusWord(row.status, t), detail: row.projectName }),
                // One group alone is the whole list, which is not cut.
                groups.length > 1
                    ? { open: isOpen(section), toggle: () => toggle(section) }
                    : undefined
            );
        });
    }, [isTodo, part, todo.rows, sorted, mine.value, filter, today, t, isOpen, toggle]);

    const empty = isTodo ? (
        todo.empty
    ) : page.status === "loading" ? (
        <TaskSkeleton rows={5} screen />
    ) : !ready ? (
        <Failed onRetry={retry} />
    ) : part === "projects" ? (
        <Message
            icon={icons.task}
            title={t.tasks.noProjects.title}
            body={t.tasks.noProjects.body}
        />
    ) : filter !== "all" && mine.value?.length ? (
        <Message icon="line.3.horizontal.decrease" title={t.tasks.noneInFilter} />
    ) : (
        <Message icon="checkmark.circle" title={t.tasks.empty.title} body={t.tasks.empty.body} />
    );

    return (
        <>
            <TabToolbar
                search={isTodo ? "todos" : "tasks"}
                menu={[
                    // A word: nobody knows what four squares open.
                    <Stack.Toolbar.Button
                        key="dashboard"
                        onPress={() => router.push("/dashboard")}
                    >
                        {t.tasks.dashboard}
                    </Stack.Toolbar.Button>,
                    isTodo
                        ? todo.menu
                        : part === "mine"
                          ? filterMenu(MY_FILTERS, filter, setFilter, t)
                          : null,
                    // Quick capture for a to-do, beside the search as the "+" of the notes is.
                    isTodo ? (
                        <Stack.Toolbar.Button
                            key="add"
                            icon="plus"
                            accessibilityLabel={t.todos.add}
                            onPress={todo.add}
                        />
                    ) : null,
                ]}
            />
            <TaskList
                rows={rows}
                onRefresh={
                    part === "todo"
                        ? () => {
                              refreshCalendar();
                              return todo.refresh();
                          }
                        : () => tasks?.refresh(part)
                }
                header={
                    <>
                        <TeamName />
                        <View
                            style={{
                                flexDirection: "row",
                                paddingHorizontal: spacing.md,
                                paddingVertical: 2,
                            }}
                        >
                            <Segments<Part>
                                grouped
                                value={part}
                                onChange={(next) => {
                                    haptics.selection();
                                    setPart(next);
                                }}
                                options={[
                                    { value: "todo", label: t.todos.title },
                                    { value: "mine", label: t.tasks.mine },
                                    { value: "projects", label: t.tasks.projects },
                                ]}
                            />
                        </View>
                        {isTodo ? (
                            <>
                                <TodayCalendar />
                                {todo.header}
                            </>
                        ) : (
                            <OfflineLine page={page} />
                        )}
                        {part === "mine" ? (
                            <FilterChip value={filter} onClear={() => setFilter("all")} />
                        ) : null}
                    </>
                }
                empty={empty}
            />
        </>
    );
}
