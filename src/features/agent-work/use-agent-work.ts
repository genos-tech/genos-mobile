import { useMemo, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { AgentBoard, AgentBoardState } from "@shared/agent-board";

const never = () => () => {};

/** What the person's AI apps do, and the place that reads it. */
export function useAgentWork(): { agents: AgentBoard | null; state: AgentBoardState | null } {
    const data = useDataState();
    const agents = data.status === "ready" ? (data.data.agents ?? null) : null;
    const state = useSyncExternalStore(agents?.subscribe ?? never, () => agents?.get() ?? null);
    return useMemo(() => ({ agents, state }), [agents, state]);
}
