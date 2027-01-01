import { useEffect, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { Tidy } from "@shared/tidy";

const never = () => () => {};

/** The answers of tidy reports, or null while the person's data is not open. */
export function useTidy(): Tidy | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.tidy : null;
}

/**
 * `wanted`: the screen shows lines that can be answered, so the kept results are read. `heard`:
 * changes when the server was reached again, and the switch is asked again if it was not read.
 */
export function useTidyState(tidy: Tidy | null, wanted: boolean, heard: unknown) {
    useEffect(() => {
        if (wanted) void tidy?.open();
    }, [tidy, wanted, heard]);
    return useSyncExternalStore(tidy?.subscribe ?? never, () => tidy?.get() ?? null);
}
