/**
 * The starred notes and folders, from the one list the search has too, and starring one. A star
 * shows at once, and goes back if the server does not take it.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import type { RowAction } from "@/components/swipe";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { Found } from "@shared/find";
import { problemOf, type Starred, starredKey } from "@shared/note-folders";
import type { NoteLists } from "@shared/notes";

const never = () => () => {};
const NONE: Found[] = [];

/**
 * A star on something of a folder that another team shared is kept with that team's, and so is not
 * in this list.
 */
function listedHere(one: Starred, lists: NoteLists | null | undefined): boolean {
    const folder =
        one.kind === "folder"
            ? Number(one.id)
            : lists?.notes.find((note) => note.id === one.id && note.kind === one.noteKind)
                  ?.folder;
    return !lists?.folders.some((known) => known.id === folder && known.external);
}

/** The list is asked for again when the screen comes to the front. */
export function useFreshFavorites() {
    const state = useDataState();
    const store = state.status === "ready" ? state.data.find.favorites : undefined;
    useFocusEffect(
        useCallback(() => {
            void store?.open();
            void store?.refresh();
        }, [store])
    );
}

export function useNoteFavorites() {
    const t = useMessages();
    const words = t.notes.folder;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const store = data?.find.favorites;
    const does = data?.noteFolders;
    const list = useSyncExternalStore(store?.subscribe ?? never, () => store?.get() ?? NONE);
    /** What was tapped here. `until`: the list it outlasts, null while it is on its way. */
    const [asked, setAsked] = useState<Record<string, { on: boolean; until: Found[] | null }>>({});

    /** The number of the last tap on each. */
    const taps = useRef<Record<string, number>>({});

    const has = (one: Starred) => {
        const key = starredKey(one);
        const tapped = asked[key];
        if (tapped && (tapped.until === null || tapped.until === list)) return tapped.on;
        return list.some(
            (found) =>
                (found.kind === "note" || found.kind === "folder") && starredKey(found) === key
        );
    };

    async function set(one: Starred, on: boolean) {
        if (!does || !store) return;
        const key = starredKey(one);
        haptics.selection();
        const tap = (taps.current[key] ?? 0) + 1;
        taps.current[key] = tap;
        setAsked((before) => ({ ...before, [key]: { on, until: null } }));
        try {
            await does.star(one, on);
            await store.refresh();
            if (taps.current[key] !== tap) return;
            // The server has it, also when the list could not be read just now.
            setAsked((before) => ({ ...before, [key]: { on, until: store.get() } }));
        } catch (error) {
            haptics.error();
            if (taps.current[key] !== tap) return;
            setAsked(({ [key]: _, ...others }) => others);
            Alert.alert(words.problem[problemOf(error)]);
        }
    }

    /** Whether a star can be offered on it. */
    const offers = (one: Starred) => !!does && listedHere(one, data?.notes.get().value);

    /** The one choice a menu offers: to star it, or to take the star away. */
    const action = (one: Starred): RowAction => {
        const on = has(one);
        return {
            key: "favorite",
            title: on ? words.unstar : words.star,
            icon: on ? "star.slash" : "star",
            color: "warn",
            run: () => void set(one, !on),
        };
    };

    return { list, offers, has, set, action };
}
