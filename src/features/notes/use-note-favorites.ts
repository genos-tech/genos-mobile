/**
 * The starred notes and folders, from the one list the search has too, and starring one. A star
 * shows at once, and goes back if the server does not take it.
 */
import { useFocusEffect } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import type { RowAction } from "@/components/swipe";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { Found } from "@shared/find";
import { problemOf, type Starred, starredKey } from "@shared/note-folders";

const never = () => () => {};
const NONE: Found[] = [];

export function useNoteFavorites() {
    const t = useMessages();
    const words = t.notes.folder;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const store = data?.find.favorites;
    const does = data?.noteFolders;
    const list = useSyncExternalStore(store?.subscribe ?? never, () => store?.get() ?? NONE);
    const [asked, setAsked] = useState<Record<string, boolean>>({});
    useFocusEffect(
        useCallback(() => {
            void store?.open();
            void store?.refresh();
        }, [store])
    );

    const has = (one: Starred) => {
        const key = starredKey(one);
        return (
            asked[key] ??
            list.some(
                (found) =>
                    (found.kind === "note" || found.kind === "folder") && starredKey(found) === key
            )
        );
    };

    async function set(one: Starred, on: boolean) {
        if (!does || !store) return;
        const key = starredKey(one);
        haptics.selection();
        setAsked((before) => ({ ...before, [key]: on }));
        try {
            await does.star(one, on);
            await store.refresh();
        } catch (error) {
            haptics.error();
            Alert.alert(words.problem[problemOf(error)]);
        } finally {
            setAsked(({ [key]: _, ...others }) => others);
        }
    }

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

    return { list, can: !!does, has, set, action };
}
