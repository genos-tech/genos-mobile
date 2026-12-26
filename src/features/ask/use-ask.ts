import { useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { AskState } from "@shared/ask";

const never = () => () => {};
const NOTHING: AskState = {
    turns: [],
    sessionId: null,
    draft: "",
    problem: null,
    opening: null,
};

/** The conversation with Genos. `ask` is null until what is kept on the device is open. */
export function useAsk() {
    const data = useDataState();
    const ask = data.status === "ready" ? data.data.ask : null;
    const state = useSyncExternalStore(ask?.subscribe ?? never, () => ask?.get() ?? NOTHING);
    return { ask, state, broken: data.status === "failed" };
}
