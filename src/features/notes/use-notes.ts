import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";

import { retryData, useDataState } from "@/features/data/data";
import type { NoteLists, Notes } from "@shared/notes";
import type { Page } from "@shared/tasks";

const never = () => () => {};
const NOT_YET: Page<never> = { status: "loading", value: null, asOf: null };
const NOT_OPENED: Page<never> = { status: "failed", value: null, asOf: null };

export interface ShownNotes {
    page: Page<NoteLists>;
    offline: boolean;
    refresh: () => Promise<void> | undefined;
    /** Try again, also when the device's own data could not be opened. */
    retry: () => void;
}

/** The lists, kept up to date while the screen is in front. */
export function useNotes(): ShownNotes {
    const state = useDataState();
    const notes: Notes | null = state.status === "ready" ? state.data.notes : null;
    const subscribe = notes?.subscribe ?? never;
    useFocusEffect(useCallback(() => notes?.watch(), [notes]));
    const page = useSyncExternalStore(
        subscribe,
        () => notes?.get() ?? (state.status === "failed" ? NOT_OPENED : NOT_YET)
    );
    const offline = useSyncExternalStore(subscribe, () => notes?.isOffline() ?? false);
    return {
        page,
        offline,
        refresh: () => notes?.refresh(),
        retry: () => (notes ? void notes.retry() : retryData()),
    };
}
