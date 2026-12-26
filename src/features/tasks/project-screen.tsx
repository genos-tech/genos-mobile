/** The tasks of one project, with a filter and a search. */
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Message } from "@/components/message-view";
import { choices, useProjectFilter } from "@/features/choices/choices";
import { ProjectTitle } from "@/features/projects/project-title";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { icons } from "@/theme";
import {
    byStatus,
    finds,
    matches,
    statusesOf,
    statusName,
    statusRow,
    stillOpen,
    topLevel,
} from "@shared/task-list";
import type { TaskRow } from "@shared/task-server";

import { FilterChip, filterMenu, PROJECT_FILTERS } from "./filter";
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
import { tintOf } from "./status";
import { TaskSkeleton } from "./task-skeleton";
import { usePage, useTasks, useTaskSearch } from "./use-tasks";

const NONE: TaskRow[] = [];

export function ProjectScreen({ id, onReady }: { id: number; onReady?: () => void }) {
    const t = useMessages();
    const router = useRouter();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const tasks = useTasks();
    const key = `project:${id}` as const;
    const page = usePage(key);
    const retry = useRetry(key);
    const [filter, setFilter] = useProjectFilter(id);
    const [typed, setTyped] = useState("");
    const query = typed.trim();
    // Finished tasks are not on the device: they are found, as in a search.
    const asking = query !== "" || filter === "Closed";
    const search = useTaskSearch(asking ? query : null, {
        projectId: id,
        statuses: statusesOf(filter),
        assigneeId: filter === "mine" ? userId : undefined,
    });
    const ready = page.status === "ready";
    // The next new task is most likely for the project that was looked at.
    useFocusEffect(
        useCallback(() => {
            if (ready) choices.set({ project: id });
        }, [ready, id])
    );

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useTestPress("project-filter", ready ? () => setFilter("Blocked") : null);

    const open = useMemo(() => stillOpen(page.value?.rows ?? NONE), [page.value]);
    const found = useMemo(() => {
        if (!asking) return null;
        const here = filter === "Closed" ? [] : open.filter((row) => finds(row, query));
        return shownOf(search, here)?.filter((row) => matches(row, filter, userId)) ?? null;
        // The search itself is a new object each time; these are what it says.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asking, open, query, filter, userId, search.found, search.offline, search.failed]);

    const { more } = search;

    const rows = useMemo((): ListRow[] => {
        const names = page.value?.statuses;
        const { rows: top, under } = topLevel(open);
        const more = (row: TaskRow) => ({
            status: statusName(row, names),
            tint: tintOf(statusRow(row, names)),
            detail: row.assignee?.name,
            personId: row.assignee?.userId,
            under: asking ? 0 : under.get(row.id),
        });
        if (asking) return group("found", null, found ?? [], more);
        // A filter looks at every level: a task must not hide under one that does not match.
        const shown = filter === "all" ? top : open.filter((row) => matches(row, filter, userId));
        return byStatus(shown).flatMap(({ key: status, rows: some }) =>
            group(status, status, some, more)
        );
    }, [asking, found, open, page.value, filter, userId]);

    const empty = asking ? (
        found ? (
            <Message
                icon={query ? "magnifyingglass" : "line.3.horizontal.decrease"}
                title={query ? t.tasks.noneFound : t.tasks.noneInFilter}
            />
        ) : search.failed ? (
            <Failed onRetry={search.again} />
        ) : (
            <TaskSkeleton rows={3} />
        )
    ) : page.status === "loading" ? (
        <TaskSkeleton rows={5} screen />
    ) : !ready ? (
        <Failed onRetry={retry} />
    ) : filter !== "all" && open.length ? (
        <Message icon="line.3.horizontal.decrease" title={t.tasks.noneInFilter} />
    ) : (
        <Message
            icon="checkmark.circle"
            title={t.tasks.noTasks.title}
            body={t.tasks.noTasks.body}
        />
    );

    if (page.status === "gone") {
        return (
            <>
                <Stack.Screen options={{ title: t.tasks.project }} />
                <TaskList
                    rows={[]}
                    empty={
                        <Message
                            icon={icons.task}
                            title={t.tasks.projectGone.title}
                            body={t.tasks.projectGone.body}
                        />
                    }
                />
            </>
        );
    }
    return (
        <>
            <Stack.Screen
                options={{
                    title: page.value?.name || t.tasks.project,
                    // Always named: options are laid over the earlier ones.
                    headerTitle: page.value?.name
                        ? () => <ProjectTitle id={id} name={page.value!.name} />
                        : undefined,
                }}
            />
            <Stack.Toolbar placement="right">
                {filterMenu(PROJECT_FILTERS, filter, setFilter, t)}
                <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t.tasks.more}>
                    <Stack.Toolbar.MenuAction
                        icon="info.circle"
                        onPress={() => router.push(`/project/${id}/profile`)}
                    >
                        {t.project.about}
                    </Stack.Toolbar.MenuAction>
                    <Stack.Toolbar.MenuAction
                        icon="rectangle.split.3x1"
                        onPress={() => router.push(`/project/${id}/board`)}
                    >
                        {t.tasks.board}
                    </Stack.Toolbar.MenuAction>
                    <Stack.Toolbar.MenuAction
                        icon="slider.horizontal.3"
                        onPress={() => router.push(`/project/${id}/manage`)}
                    >
                        {t.tasks.manage}
                    </Stack.Toolbar.MenuAction>
                </Stack.Toolbar.Menu>
            </Stack.Toolbar>
            <Stack.SearchBar
                placeholder={t.tasks.search}
                placement="integratedButton"
                autoCapitalize="none"
                onChangeText={(event) => setTyped(event.nativeEvent.text)}
                onCancelButtonPress={() => setTyped("")}
            />
            <TaskList
                rows={rows}
                onRefresh={asking ? search.again : () => tasks?.refresh(key)}
                onEnd={asking ? more : null}
                header={
                    <>
                        {asking && search.offline ? (
                            <Line text={t.tasks.searchOffline} />
                        ) : (
                            <OfflineLine page={page} />
                        )}
                        <FilterChip value={filter} onClear={() => setFilter("all")} />
                    </>
                }
                empty={empty}
            />
        </>
    );
}
