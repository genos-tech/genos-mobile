/** What the search keeps for as long as the person is signed in to a team. */
import type { Api } from "@shared/api";
import { createFavorites, loadFavorites } from "@shared/favorites";
import { createFinder, type Scope } from "@shared/find";
import { createRecent, type RecentStore } from "@shared/recent";

export function findParts({
    store,
    api,
    teamId,
    userId,
    onError,
}: {
    store: RecentStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    userId: string;
    onError: (error: unknown) => void;
}) {
    return {
        recent: createRecent({ store, onError }),
        favorites: createFavorites({
            store,
            load: api ? () => loadFavorites(api, teamId, userId) : null,
            onError,
        }),
        finder: (scope: Scope) => createFinder({ api, teamId, scope, onError }),
    };
}

export type FindParts = ReturnType<typeof findParts>;
