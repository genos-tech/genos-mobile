/** The starred notes and folders, and starring one. */
import type { RowAction } from "@/components/swipe";
import { useDataState } from "@/features/data/data";
import { useStarred } from "@/features/find/use-stars";
import { useMessages } from "@/i18n";
import type { Found } from "@shared/find";
import { type Starred, starredKey } from "@shared/note-folders";

export { useFreshFavorites } from "@/features/find/use-stars";

export function useNoteFavorites() {
    const words = useMessages().notes.folder;
    const state = useDataState();
    const does = state.status === "ready" ? state.data.noteFolders : undefined;
    const starred = useStarred();

    const has = (one: Starred) => {
        const key = starredKey(one);
        return starred.has(
            key,
            (found: Found) =>
                (found.kind === "note" || found.kind === "folder") && starredKey(found) === key
        );
    };

    async function set(one: Starred, on: boolean) {
        if (!does) return;
        await starred.set(starredKey(one), on, () => does.star(one, on));
    }

    /** Whether stars can be offered at all. */
    const offers = !!does;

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

    return { list: starred.list, offers, has, set, action };
}
