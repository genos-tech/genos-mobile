import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { ApiError } from "@shared/api";
import type { Found, SearchOptions } from "@shared/task-server";
import { changedRows, type Page, type PageKey, type PageValue, type Tasks } from "@shared/tasks";

const never = () => () => {};
const NOT_YET: Page<never> = { status: "loading", value: null, asOf: null };
const NOT_OPENED: Page<never> = { status: "failed", value: null, asOf: null };

export function useTasks(): Tasks | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.tasks : null;
}

/** One page, kept up to date while its screen is in front. Null: not wanted now. */
export function usePage<K extends PageKey>(key: K | null): Page<PageValue<K>> {
    const failed = useDataState().status === "failed";
    const tasks = useTasks();
    useFocusEffect(
        useCallback(() => (key === null ? undefined : tasks?.watch(key)), [tasks, key])
    );
    return useSyncExternalStore(tasks?.subscribe ?? never, () =>
        tasks && key !== null ? tasks.get(key) : failed ? NOT_OPENED : NOT_YET
    );
}

/** Whether a task's page shows "Effort": it has one, or other tasks of its project do. */
export function useEffortShown(
    task: { effort?: string | null; projectId: number | null } | undefined
): boolean {
    const tasks = useTasks();
    const projectId = task?.projectId ?? null;
    const [used, setUsed] = useState<number | null>(null);
    useEffect(() => {
        if (!tasks || projectId === null) return;
        let here = true;
        tasks
            .usesEffort(projectId)
            .then((yes) => here && yes && setUsed(projectId))
            .catch(() => {});
        return () => {
            here = false;
        };
    }, [tasks, projectId]);
    return !!task?.effort || (projectId !== null && used === projectId);
}

export function useOffline(): boolean {
    const tasks = useTasks();
    return useSyncExternalStore(tasks?.subscribe ?? never, () => tasks?.isOffline() ?? false);
}

/** Typing pauses this long before the server is asked. */
const PAUSE_MS = 300;

export interface Search {
    /** Null until there is an answer to this very question. */
    found: Found["rows"] | null;
    failed: boolean;
    offline: boolean;
    more: (() => void) | null;
    again: () => void;
}

/** Finds tasks on the server while `query` is not null. An empty one finds all of them. */
export function useTaskSearch(query: string | null, where: SearchOptions): Search {
    const tasks = useTasks();
    const { projectId, statuses, assigneeId } = where;
    const only = statuses?.join(",") ?? "";
    const [attempt, setAttempt] = useState(0);
    const asked =
        query === null ? null : JSON.stringify([query, projectId, only, assigneeId, attempt]);
    const [answer, setAnswer] = useState<{
        to: string;
        found: Found | null;
        offline: boolean;
    } | null>(null);
    const [busy, setBusy] = useState(false);

    const ask = useCallback(
        (offset: number) =>
            tasks!.search(query ?? "", {
                projectId,
                statuses: only ? (only.split(",") as SearchOptions["statuses"]) : undefined,
                assigneeId,
                offset,
            }),
        [tasks, query, projectId, only, assigneeId]
    );

    useEffect(() => {
        if (asked === null || !tasks) return;
        let current = true;
        const timer = setTimeout(
            () => {
                ask(0).then(
                    (found) => current && setAnswer({ to: asked, found, offline: false }),
                    (error: unknown) =>
                        current &&
                        setAnswer({
                            to: asked,
                            found: null,
                            offline: error instanceof ApiError && error.kind === "offline",
                        })
                );
            },
            query ? PAUSE_MS : 0
        );
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [asked, tasks, ask, query]);

    // The answer is not a page of the store, which would show there what is changed in its rows.
    useEffect(
        () =>
            tasks?.follow((id, change) => {
                // It was not saved: as it is on the server again.
                if (!change) return setAttempt((count) => count + 1);
                setAnswer((now) => {
                    const rows = now?.found && changedRows(now.found.rows, id, change);
                    if (!now?.found || !rows || rows === now.found.rows) return now;
                    return { ...now, found: { ...now.found, rows } };
                });
            }),
        [tasks]
    );

    // What was found without a connection is not all: back online, the same is asked again.
    const offline = useOffline();
    const wasOffline = useRef(offline);
    useEffect(() => {
        if (wasOffline.current && !offline) setAttempt((count) => count + 1);
        wasOffline.current = offline;
    }, [offline]);

    const mine = answer?.to === asked ? answer : null;
    const more = () => {
        if (busy || !mine?.found) return;
        const { found } = mine;
        setBusy(true);
        // One that was changed since may not be among them any more on the server.
        const states = only ? only.split(",") : null;
        ask(found.rows.filter((row) => !states || states.includes(row.status)).length)
            .then((next) =>
                setAnswer((now) => {
                    // Another question was asked meanwhile.
                    if (now?.to !== mine.to || !now.found) return now;
                    const here = now.found.rows;
                    const known = new Set(here.map((row) => row.id));
                    const rows = next.rows.filter((row) => !known.has(row.id));
                    return { ...now, found: { rows: [...here, ...rows], more: next.more } };
                })
            )
            // What is there stays; the end of the list asks again.
            .catch(() => {})
            .finally(() => setBusy(false));
    };
    return {
        found: mine?.found?.rows ?? null,
        failed: !!mine && !mine.found,
        offline: !!mine?.offline,
        more: mine?.found?.more ? more : null,
        again: () => setAttempt((count) => count + 1),
    };
}
