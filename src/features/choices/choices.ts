/** The open team's kept choices, for the screens (`shared/choices.ts`). */
import { useCallback, useSyncExternalStore } from "react";

import { log } from "@/platform/log";
import {
    type Choices,
    createChoices,
    FIRST_VIEW,
    projectKey,
    type ProjectView,
    withProjectFilter,
    withProjectView,
} from "@shared/choices";
import type { TaskFilter } from "@shared/task-list";

export const choices = createChoices((error) =>
    log.warn("choices.failed", { name: (error as Error).name })
);

export const useChoicesReady = (): boolean =>
    useSyncExternalStore(choices.subscribe, choices.isReady);

/** One choice, and how to change it. It is there in the first drawing of a screen. */
export function useChoice<K extends keyof Choices>(
    key: K
): [Choices[K], (next: Choices[K] | ((now: Choices[K]) => Choices[K])) => void] {
    const value = useSyncExternalStore(choices.subscribe, () => choices.get()[key]);
    const set = useCallback(
        (next: Choices[K] | ((now: Choices[K]) => Choices[K])) =>
            choices.set({
                [key]: typeof next === "function" ? next(choices.get()[key]) : next,
            }),
        [key]
    );
    return [value, set];
}

/** The filter of one project's tasks. */
export function useProjectFilter(project: number): [TaskFilter, (next: TaskFilter) => void] {
    const [filters, setFilters] = useChoice("projectFilters");
    const set = useCallback(
        (next: TaskFilter) => setFilters((now) => withProjectFilter(now, project, next)),
        [project, setFilters]
    );
    return [filters[projectKey(project)] ?? "all", set];
}

/** How one project's page is shown. */
export function useProjectView(project: number): [ProjectView, (c: Partial<ProjectView>) => void] {
    const [views, setViews] = useChoice("projectViews");
    const set = useCallback(
        (change: Partial<ProjectView>) => setViews((now) => withProjectView(now, project, change)),
        [project, setViews]
    );
    return [views[projectKey(project)] ?? FIRST_VIEW, set];
}
