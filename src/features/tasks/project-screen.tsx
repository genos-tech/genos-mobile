/** The tasks of one project, with a filter and a search. */
import { Stack } from "expo-router";
import { useEffect, useMemo, useState } from "react";

import { Message } from "@/components/message-view";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import {
    byStatus,
    finds,
    matches,
    statusesOf,
    statusName,
    stillOpen,
    type TaskFilter,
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
import { TaskSkeleton } from "./task-skeleton";
import { usePage, useTasks, useTaskSearch } from "./use-tasks";

const NONE: TaskRow[] = [];

export function ProjectScreen({ id, onReady }: { id: number; onReady?: () => void }) {
    const t = useMessages();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const tasks = useTasks();
    const key = `project:${id}` as const;
    const page = usePage(key);
    const retry = useRetry(key);
    const [filter, setFilter] = useState<TaskFilter>("all");
    const [typed, setTyped] = useState("");
    const query = typed.trim();
    // Finished tasks are not on the device: they are found, as in a search.
    const asking = query !== "" || filter === "Closed";
    const search = useTaskSearch(asking ? query : null, {
        projectId: id,
        statuses: statusesOf(filter),
    });
    const ready = page.status === "ready";

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useTestPress("project-filter", ready ? () => setFilter("Blocked") : null);

    const open = useMemo(() => stillOpen(page.value?.rows ?? NONE), [page.value]);
    const found = useMemo(() => {
        if (!asking) return null;
        const here = filter === "Closed" ? [] : open.filter((row) => finds(row, query));
        // "Mine" is not something that the server's search knows.
        return shownOf(search, here)?.filter((row) => matches(row, filter, userId)) ?? null;
        // The search itself is a new object each time; these are what it says.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asking, open, query, filter, userId, search.found, search.offline, search.failed]);

    // All that came were someone else's: the next ones may not be.
    const { more } = search;
    const next = found?.length === 0 && search.found ? more : null;
    const seen = search.found?.length;
    useEffect(() => {
        next?.();
        // Once for each answer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [!next, seen]);

    const rows = useMemo((): ListRow[] => {
        const names = page.value?.statuses;
        const { rows: top, under } = topLevel(open);
        const more = (row: TaskRow) => ({
            status: statusName(row, names),
            detail: row.assignee?.name,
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
        found && !next ? (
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
        <TaskSkeleton />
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
                            icon="list.bullet.rectangle"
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
            <Stack.Screen options={{ title: page.value?.name || t.tasks.project }} />
            <Stack.Toolbar placement="right">
                {filterMenu(PROJECT_FILTERS, filter, setFilter, t)}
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
