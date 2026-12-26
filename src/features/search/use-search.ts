import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useIsOffline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import type { SearchState } from "@shared/search";

const never = () => () => {};
const NOTHING: SearchState = {
    query: "",
    hits: [],
    read: false,
    broken: false,
    server: "none",
    more: false,
    older: "end",
    back: null,
};

/**
 * Search in every chat, or in one. Only what the person types now is asked for. `wanted`: false
 * while what is typed is looked for elsewhere, and not in messages.
 */
export function useSearch(channelId?: string, wanted = true) {
    const [typed, setTyped] = useState("");
    const { refs } = useMessages().chats.row;
    const data = useDataState();
    const ready = data.status === "ready" ? data.data : null;
    const search = useMemo(() => ready?.search(refs, channelId) ?? null, [ready, refs, channelId]);
    useEffect(() => () => search?.close(), [search]);
    useEffect(() => search?.ask(wanted ? typed : ""), [search, typed, wanted]);
    const state = useSyncExternalStore(search?.subscribe ?? never, () => search?.get() ?? NOTHING);

    // What was found without a connection is not all: back online, the same is asked again.
    const offline = useIsOffline();
    const before = useRef(offline);
    useEffect(() => {
        if (before.current && !offline) search?.again();
        before.current = offline;
    }, [offline, search]);

    return { typed: typed.trim(), setTyped, state, search, offline };
}
