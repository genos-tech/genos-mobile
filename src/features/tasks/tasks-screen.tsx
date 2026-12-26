/** The tab: the person's own tasks and the projects, and a search in all of them. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { Segments } from "@/components/segments";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { icons, spacing } from "@/theme";
import type { Project } from "@shared/projects";
import { byDay, finds, matches, type TaskFilter } from "@shared/task-list";

import { FilterChip, filterMenu, MY_FILTERS } from "./filter";
import {
    Failed,
    group,
    Line,
    type ListRow,
    OfflineLine,
    shownOf,
    TaskList,
    useRetry,
} from "./task-list";
import { TaskSkeleton } from "./task-skeleton";
import type { SearchBarCommands } from "react-native-screens";
import { usePage, useTasks, useTaskSearch } from "./use-tasks";

type Part = "mine" | "projects";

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
    const [part, setPart] = useState<Part>("mine");
    const [filter, setFilter] = useState<TaskFilter>("all");
    const [typed, setTyped] = useState("");
    const query = typed.trim();
    const bar = useRef<SearchBarCommands>(null);
    const searching = query !== "";

    const mine = usePage("mine");
    const projects = usePage(part === "projects" || searching ? "projects" : null);
    const page = part === "mine" ? mine : projects;
    const search = useTaskSearch(searching ? query : null, {});
    const retry = useRetry(part);
    const ready = page.status === "ready";

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useTestPress("projects", ready ? () => setPart("projects") : null);
    useTestPress("tasks-search", ready ? () => bar.current?.focus() : null);

    const sorted = useMemo(
        () => [...(projects.value ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
        [projects.value]
    );
    const here = useMemo(
        () => (searching ? (mine.value ?? []).filter((row) => finds(row, query)) : []),
        [mine.value, searching, query]
    );
    const found = searching ? shownOf(search, here) : null;

    const rows = useMemo((): ListRow[] => {
        if (searching) {
            const wanted = query.toLocaleLowerCase();
            const named = sorted.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
            return [
                ...(named.length
                    ? [{ key: "projects", heading: t.tasks.projects, count: named.length }]
                    : []),
                ...projectRows(named),
                // How many tasks there are is not known: more come at the end.
                ...(named.length && found?.length
                    ? [{ key: "tasks", heading: t.tabs.tasks, count: 0 }]
                    : []),
                ...group("found", null, found ?? [], (row) => ({
                    status: row.status,
                    detail: row.projectName,
                })),
            ];
        }
        if (part === "projects") return projectRows(sorted);
        const shown = (mine.value ?? []).filter((row) => matches(row, filter, ""));
        return byDay(shown, today).flatMap(({ key, rows: some }) =>
            group(key, t.tasks.groups[key], some, (row) => ({
                status: row.status,
                detail: row.projectName,
            }))
        );
    }, [searching, query, part, sorted, found, mine.value, filter, today, t]);

    const empty = searching ? (
        found ? (
            <Message icon="magnifyingglass" title={t.tasks.noneFound} />
        ) : search.failed ? (
            <Failed onRetry={search.again} />
        ) : (
            <TaskSkeleton rows={3} />
        )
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
                menu={
                    searching
                        ? null
                        : [
                              <Stack.Toolbar.Button
                                  key="dashboard"
                                  icon={icons.dashboard}
                                  accessibilityLabel={t.tasks.dashboard}
                                  onPress={() => router.push("/dashboard")}
                              />,
                              part === "mine"
                                  ? filterMenu(MY_FILTERS, filter, setFilter, t)
                                  : null,
                          ]
                }
            />
            <Stack.SearchBar
                ref={bar}
                placeholder={t.tasks.search}
                placement="integratedButton"
                autoCapitalize="none"
                onChangeText={(event) => setTyped(event.nativeEvent.text)}
                onCancelButtonPress={() => setTyped("")}
            />
            <TaskList
                rows={rows}
                // The projects can be there before the tasks, or without them.
                footer={searching && !found ? empty : undefined}
                onRefresh={searching ? search.again : () => tasks?.refresh(part)}
                onEnd={searching ? search.more : null}
                header={
                    searching ? (
                        search.offline ? (
                            <Line text={t.tasks.searchOffline} />
                        ) : null
                    ) : (
                        <>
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
                                        { value: "mine", label: t.tasks.mine },
                                        { value: "projects", label: t.tasks.projects },
                                    ]}
                                />
                            </View>
                            <OfflineLine page={page} />
                            {part === "mine" ? (
                                <FilterChip value={filter} onClear={() => setFilter("all")} />
                            ) : null}
                        </>
                    )
                }
                empty={empty}
            />
        </>
    );
}
