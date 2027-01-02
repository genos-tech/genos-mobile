/** The tasks of one project, with a filter and a search. */
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { Segments } from "@/components/segments";
import { useShowAll } from "@/components/show-more-row";
import { choices, useProjectFilter, useProjectView } from "@/features/choices/choices";
import { useFreshFavorites, useStar } from "@/features/find/use-stars";
import { ProjectTitle } from "@/features/projects/project-title";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { icons, spacing } from "@/theme";
import type { ProjectPart } from "@shared/choices";
import {
    byStatus,
    currentSprint,
    finds,
    matches,
    statusesOf,
    statusName,
    statusRow,
    stillOpen,
    topLevel,
} from "@shared/task-list";
import type { TaskRow } from "@shared/task-server";

import { format } from "@shared/format";

import { FilterChip, filterMenu, filterSubmenu, PROJECT_FILTERS } from "./filter";
import { milestoneRows, SprintHead } from "./plan-rows";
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
import { tintOf, statusWord } from "./status";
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
    const { isOpen, toggle } = useShowAll();
    const [typed, setTyped] = useState("");
    const query = typed.trim();
    const [view, setView] = useProjectView(id);
    const planKey = `plan:${id}` as const;
    const plan = usePage(planKey);
    const retryPlan = useRetry(planKey);
    const today = useToday();
    const sprint = currentSprint(plan.value?.sprints ?? [], today);
    /**
     * Whether a kept sprint was over when the plan was first there: then the tasks are shown.
     * Decided once a visit, so that a newer plan does not move the page under a finger.
     */
    const [over, setOver] = useState<boolean>();
    if (over === undefined && plan.status === "ready") {
        setOver(view.part === "sprint" && !sprint);
    }
    // Sprints show only where the project has them.
    const sprinting = !!plan.value?.sprints.length;
    const chosen =
        view.part === "sprint" && (over || (plan.status === "ready" && !sprinting))
            ? "tasks"
            : view.part;
    const setChosen = (next: ProjectPart) => {
        // A part asked for is shown, whatever it holds.
        setOver(false);
        setView({ part: next });
    };
    // A search is for tasks, wherever it is started.
    const part = query ? "tasks" : chosen;
    /** A third button after the name: "+", or the filter while it is on. */
    const third = part !== "tasks" || filter !== "all";
    const unfolded = view.closed;
    // Finished tasks are not on the device: they are found, as in a search.
    const asking = query !== "" || (part === "tasks" && filter === "Closed");
    const search = useTaskSearch(asking ? query : null, {
        projectId: id,
        statuses: statusesOf(filter),
        assigneeId: filter === "mine" ? userId : undefined,
    });
    const ready = page.status === "ready";
    useFreshFavorites();
    const star = useStar(page.status === "gone" ? null : { kind: "project", id });
    useTestPress("project-star", ready && star && !star.on ? star.toggle : null);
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
    const planned = plan.status === "ready";
    useTestPress("project-milestones", planned ? () => setChosen("milestones") : null);
    useTestPress("project-sprint", planned ? () => setChosen("sprint") : null);
    useTestPress(
        "milestones-fold",
        planned
            ? () => {
                  setChosen("milestones");
                  setView({ closed: true });
              }
            : null
    );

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
            status: statusWord(statusName(row, names), t),
            tint: tintOf(statusRow(row, names)),
            detail: row.assignee?.name,
            personId: row.assignee?.userId,
            under: asking ? 0 : under.get(row.id),
        });
        if (asking) return group("found", null, found ?? [], more);
        // A filter looks at every level: a task must not hide under one that does not match.
        const shown = filter === "all" ? top : open.filter((row) => matches(row, filter, userId));
        const groups = byStatus(shown);
        return groups.flatMap(({ key: status, rows: some }) => {
            const section = `project:${id}:${status}`;
            // One group alone is the whole list, which is not cut.
            const fold =
                groups.length > 1
                    ? { open: isOpen(section), toggle: () => toggle(section) }
                    : undefined;
            return group(status, statusWord(status, t), some, more, fold);
        });
    }, [asking, found, open, page.value, filter, userId, id, isOpen, toggle, t]);

    const newMilestone = () =>
        router.push(
            part === "sprint" && sprint
                ? `/new-milestone?project=${id}&sprint=${sprint.id}`
                : `/new-milestone?project=${id}`
        );
    const inSprint = useMemo(
        () => plan.value?.milestones.filter((one) => one.sprintId === sprint?.id) ?? [],
        [plan.value, sprint?.id]
    );
    const planRows = useMemo((): ListRow[] => {
        if (part === "tasks" || !plan.value) return [];
        const names = page.value?.statuses;
        const fold = {
            text: (count: number) => format(t.tasks.plan.closed, { count }),
            toggle: () => setView({ closed: !unfolded }),
        };
        if (part === "milestones") {
            return milestoneRows(plan.value.milestones, names, unfolded, fold);
        }
        if (!sprint) return [];
        const ids = new Set(inSprint.map((one) => one.id));
        const mine = open.filter(
            (row) =>
                !row.isMilestone &&
                (row.sprintId === sprint.id ||
                    (row.milestoneId !== null && ids.has(row.milestoneId)))
        );
        const marks = milestoneRows(inSprint, names, unfolded, fold);
        const groups = byStatus(mine);
        const works = groups.flatMap(({ key: status, rows: some }) => {
            const section = `sprint:${id}:${status}`;
            const says = (row: TaskRow) => ({
                status: statusWord(statusName(row, names), t),
                tint: tintOf(statusRow(row, names)),
                detail: row.assignee?.name,
                personId: row.assignee?.userId,
            });
            return group(
                status,
                statusWord(status, t),
                some,
                says,
                groups.length > 1 || marks.length
                    ? { open: isOpen(section), toggle: () => toggle(section) }
                    : undefined
            );
        });
        if (!marks.length && !works.length) return [];
        return [
            { key: "sprint", shown: <SprintHead sprint={sprint} milestones={inSprint} /> },
            ...marks,
            ...works,
        ];
    }, [
        part,
        plan.value,
        page.value,
        sprint,
        inSprint,
        open,
        unfolded,
        setView,
        t,
        id,
        isOpen,
        toggle,
    ]);

    const newButton = <Button title={t.tasks.plan.new} onPress={newMilestone} />;
    const planEmpty =
        plan.status === "loading" ? (
            <TaskSkeleton rows={4} screen />
        ) : !planned ? (
            <Failed onRetry={retryPlan} />
        ) : part === "milestones" ? (
            <Message icon="flag" title={t.tasks.plan.noMilestones}>
                {newButton}
            </Message>
        ) : (
            <Message
                icon="arrow.triangle.2.circlepath"
                title={sprint ? t.tasks.plan.emptySprint : t.tasks.plan.noSprint}
            >
                {sprint ? newButton : null}
            </Message>
        );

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
                        ? () => (
                              <ProjectTitle
                                  id={id}
                                  name={page.value!.name}
                                  starred={star?.on}
                                  third={third}
                              />
                          )
                        : undefined,
                }}
            />
            <Stack.Toolbar placement="right">
                {/* The filter is in "..." while it is off, and here while it is on. */}
                {part !== "tasks" ? (
                    <Stack.Toolbar.Button
                        key="new"
                        icon="plus"
                        accessibilityLabel={t.tasks.plan.new}
                        onPress={newMilestone}
                    />
                ) : filter !== "all" ? (
                    filterMenu(PROJECT_FILTERS, filter, setFilter, t)
                ) : null}
                <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t.tasks.more}>
                    {part === "tasks" && filter === "all"
                        ? filterSubmenu(PROJECT_FILTERS, filter, setFilter, t)
                        : null}
                    {star ? (
                        <Stack.Toolbar.MenuAction
                            icon={star.on ? "star.slash" : "star"}
                            onPress={star.toggle}
                        >
                            {star.on ? t.notes.folder.unstar : t.notes.folder.star}
                        </Stack.Toolbar.MenuAction>
                    ) : null}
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
                rows={part === "tasks" ? rows : planRows}
                onRefresh={
                    asking ? search.again : () => tasks?.refresh(part === "tasks" ? key : planKey)
                }
                onEnd={asking ? more : null}
                header={
                    <>
                        {query ? null : (
                            <View style={{ flexDirection: "row", paddingHorizontal: spacing.md }}>
                                <Segments<ProjectPart>
                                    grouped
                                    value={chosen}
                                    onChange={setChosen}
                                    options={[
                                        { value: "tasks", label: t.tasks.plan.tasks },
                                        { value: "milestones", label: t.tasks.plan.milestones },
                                        ...(sprinting || chosen === "sprint"
                                            ? [
                                                  {
                                                      value: "sprint" as const,
                                                      label: t.tasks.plan.sprint,
                                                  },
                                              ]
                                            : []),
                                    ]}
                                />
                            </View>
                        )}
                        {asking && search.offline ? (
                            <Line text={t.tasks.searchOffline} />
                        ) : (
                            <OfflineLine page={part === "tasks" ? page : plan} />
                        )}
                        {part === "tasks" ? (
                            <FilterChip value={filter} onClear={() => setFilter("all")} />
                        ) : null}
                    </>
                }
                empty={part === "tasks" ? empty : planEmpty}
            />
        </>
    );
}
