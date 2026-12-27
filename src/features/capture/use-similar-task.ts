import { useEffect, useState } from "react";

import { useDataState } from "@/features/data/data";
import type { SimilarTask } from "@shared/title-hint";

/** Long enough that it is a pause and not the next word. The same as on the web. */
const PAUSE_MS = 500;

/**
 * A task that is very likely the one being written, asked for when the typing pauses. The one that
 * was found stays until the next answer, so that the line does not come and go with every letter.
 * Null for `title` or `projectId`: there is nothing to look for, and no line.
 */
export function useSimilarTask(projectId: number | null, title: string | null) {
    const state = useDataState();
    const hint = state.status === "ready" ? state.data.titleHint : null;
    const [found, setFound] = useState<{ projectId: number; task: SimilarTask } | null>(null);
    const nothing = !hint || projectId === null || !title;
    // Not kept for the next title, which may be about something else.
    if (nothing && found) setFound(null);
    useEffect(() => {
        if (!hint || projectId === null || !title) return;
        let stale = false;
        const pause = setTimeout(() => {
            void hint.find(projectId, title).then((task) => {
                if (!stale) setFound(task && { projectId, task });
            });
        }, PAUSE_MS);
        return () => {
            stale = true;
            clearTimeout(pause);
        };
    }, [hint, projectId, title]);
    return !nothing && found?.projectId === projectId ? found.task : null;
}
