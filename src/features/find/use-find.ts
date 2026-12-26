/** What the search shows: the device's finds, the server's, and what was opened or starred. */
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useIsOffline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { useSearch } from "@/features/search/use-search";
import { useTodos } from "@/features/todos/use-todos";
import { log } from "@/platform/log";
import { type Device, type FinderState, type Found, keptTasks, type Scope } from "@shared/find";
import type { RecentItem } from "@shared/recent";

const never = () => () => {};
const NOT_ASKED: FinderState = { query: "", items: [], server: "none", named: null };
const NO_TASKS = keptTasks([]);
const NO_RECENT: RecentItem[] = [];
const NO_FAVORITES: Found[] = [];

export function useFind(scope: Scope) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const inChats = scope === "all" || scope === "chats";
    const messages = useSearch(undefined, inChats);
    const query = messages.typed;

    const finder = useMemo(() => data?.find.finder(scope) ?? null, [data, scope]);
    useEffect(() => () => finder?.close(), [finder]);
    useEffect(() => finder?.ask(query), [finder, query]);
    const server = useSyncExternalStore(
        finder?.subscribe ?? never,
        () => finder?.get() ?? NOT_ASKED
    );
    const offline = useIsOffline();
    const before = useRef(offline);
    useEffect(() => {
        if (before.current && !offline) finder?.again();
        before.current = offline;
    }, [offline, finder]);

    // Read when the screen is come to, and not while the person types: rows would move.
    const [kept, setKept] = useState<ReturnType<typeof keptTasks> | null>(null);
    useFocusEffect(
        useCallback(() => {
            if (!data) return;
            const failed = (error: unknown) =>
                log.warn("find.failed", { name: (error as Error).name });
            data.store.taskPages().then((pages) => setKept(keptTasks(pages)), failed);
            if (!data.notes.get().value) void data.notes.fresh(0);
            void data.find.recent.open();
            void data.find.favorites.open();
            void data.find.favorites.refresh();
        }, [data])
    );

    const { todos } = useTodos(false);
    const notes = useSyncExternalStore(
        data?.notes.subscribe ?? never,
        () => data?.notes.get().value ?? null
    );
    const recent = useSyncExternalStore(
        data?.find.recent.subscribe ?? never,
        () => data?.find.recent.get() ?? NO_RECENT
    );
    const favorites = useSyncExternalStore(
        data?.find.favorites.subscribe ?? never,
        () => data?.find.favorites.get() ?? NO_FAVORITES
    );
    const device = useMemo(
        (): Device => ({ ...(kept ?? NO_TASKS), notes, todos }),
        [kept, notes, todos]
    );

    return {
        query,
        messages,
        /** The finder's state, for what is typed now. */
        server:
            server.query === query
                ? server
                : ({ ...NOT_ASKED, query, server: query ? "asking" : "none" } as FinderState),
        again: () => {
            messages.search?.again();
            finder?.again();
        },
        device,
        /** Whether what the device keeps has been read. */
        ready: kept !== null,
        recent,
        favorites,
        offline,
    };
}
