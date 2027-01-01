/** The person's tags on group chats, as they were last read. */
import { useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { GroupTags } from "@shared/group-tags";

const never = () => () => {};
const NONE: GroupTags = {};

export function useGroupTags(): GroupTags {
    const state = useDataState();
    const store = state.status === "ready" ? state.data.groupTags : undefined;
    return useSyncExternalStore(store?.subscribe ?? never, () => store?.get() ?? NONE);
}
