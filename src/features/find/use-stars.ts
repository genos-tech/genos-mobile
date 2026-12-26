/**
 * Stars, from the one list the search has too. A star shows at once where it was tapped, and goes
 * back if the server does not take it.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import type { Found } from "@shared/find";
import { problemOf } from "@shared/note-folders";

const never = () => () => {};
const NONE: Found[] = [];

/** The list is asked for again when the screen comes to the front. */
export function useFreshFavorites(wanted = true) {
    const state = useDataState();
    const store = state.status === "ready" ? state.data.find?.favorites : undefined;
    useFocusEffect(
        useCallback(() => {
            if (!wanted) return;
            void store?.open();
            void store?.refresh();
        }, [store, wanted])
    );
}

export function useStarred() {
    const words = useMessages().notes.folder;
    const state = useDataState();
    const store = state.status === "ready" ? state.data.find?.favorites : undefined;
    const list = useSyncExternalStore(store?.subscribe ?? never, () => store?.get() ?? NONE);
    /** What was tapped here. `until`: the list it outlasts, null while it is on its way. */
    const [asked, setAsked] = useState<Record<string, { on: boolean; until: Found[] | null }>>({});

    /** The number of the last tap on each. */
    const taps = useRef<Record<string, number>>({});

    /** `listed`: whether the list has it. */
    const has = (key: string, listed: (found: Found) => boolean) => {
        const tapped = asked[key];
        if (tapped && (tapped.until === null || tapped.until === list)) return tapped.on;
        return list.some(listed);
    };

    async function set(key: string, on: boolean, write: () => Promise<unknown>) {
        if (!store) return;
        haptics.selection();
        const tap = (taps.current[key] ?? 0) + 1;
        taps.current[key] = tap;
        setAsked((before) => ({ ...before, [key]: { on, until: null } }));
        try {
            await write();
            await store.refresh();
            if (taps.current[key] !== tap) return;
            // The server has it, also when the list could not be read just now.
            setAsked((before) => ({ ...before, [key]: { on, until: store.get() } }));
            announce(on ? words.starred : words.unstarred);
        } catch (error) {
            haptics.error();
            if (taps.current[key] !== tap) return;
            setAsked(({ [key]: _, ...others }) => others);
            Alert.alert(words.problem[problemOf(error)]);
        }
    }

    return { list, has, set };
}

/** The star of one milestone or project. Null until the person's data is open. */
export function useStar(
    one: { kind: "milestone" | "project"; id: number; taskId?: string } | null
) {
    const state = useDataState();
    const stars = state.status === "ready" ? state.data.find?.stars : null;
    const { has, set } = useStarred();
    if (!one || !stars) return null;
    const { kind, id, taskId } = one;
    const key = `${kind}:${id}`;
    const on = has(key, (found) =>
        kind === "project"
            ? found.kind === "project" && found.id === String(id)
            : found.kind === "task" && !!found.milestone && found.id === taskId
    );
    return { on, toggle: () => void set(key, !on, () => stars[kind](id, !on)) };
}
