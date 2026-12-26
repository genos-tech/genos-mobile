import { useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { Safety, SafetyState } from "@shared/safety";

const never = () => () => {};
const none: ReadonlySet<string> = new Set();

/** Report and block, or null while the person's data is not open. */
export function useSafety(): Safety | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.safety : null;
}

export function useSafetyState(): SafetyState | null {
    const safety = useSafety();
    return useSyncExternalStore(safety?.subscribe ?? never, () => safety?.get() ?? null);
}

/** The server offers report and block: without it, nothing of them is shown. */
export const useSafetyOn = (): boolean => useSafetyState()?.on ?? false;

/** The people this person blocked. */
export const useBlockedIds = (): ReadonlySet<string> => useSafetyState()?.ids ?? none;
