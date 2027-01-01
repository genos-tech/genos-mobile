import { useCallback, useEffect, useState } from "react";

import { retryData, useDataState } from "@/features/data/data";
import { log } from "@/platform/log";
import type { ProfileAnswer } from "@shared/project-profile";

interface Read {
    /** Null while there is nothing to show. */
    answer: ProfileAnswer | null;
    /** The server was asked and could not be reached: what is shown is what was kept. */
    failed: boolean;
    /** Of which project. */
    id?: number | null;
}

/** What is kept at once, then what the server says, and again after a change made here. */
export function useProjectProfile(id: number | null) {
    const state = useDataState();
    const profiles = state.status === "ready" ? state.data.projectProfiles : null;
    const [read, setRead] = useState<Read>({ answer: null, failed: false });
    const [attempt, setAttempt] = useState(0);
    useEffect(
        () =>
            profiles?.onChange((projectId, answer) => {
                if (projectId !== id) return;
                if (answer) setRead({ answer, failed: false, id });
                else setAttempt((n) => n + 1);
            }),
        [profiles, id]
    );
    useEffect(() => {
        if (!profiles || id === null) return;
        let over = false;
        const show = (answer: ProfileAnswer | null, failed: boolean) => {
            // What is shown of another project is not kept for this one.
            if (!over) {
                setRead((was) => ({
                    answer: answer ?? (was.id === id ? was.answer : null),
                    failed,
                    id,
                }));
            }
        };
        void (async () => {
            const kept = await profiles.kept(id).catch(() => null);
            if (kept) show(kept, false);
            try {
                show(await profiles.load(id), false);
            } catch (error) {
                log.warn("project.profile_failed", { name: (error as Error).name });
                show(null, true);
            }
        })();
        return () => void (over = true);
    }, [profiles, id, attempt]);
    const retry = useCallback(() => {
        if (!profiles) return retryData();
        setRead((was) => ({ ...was, failed: false }));
        setAttempt((n) => n + 1);
    }, [profiles]);
    const answer = read.id === id ? read.answer : null;
    return { answer, failed: read.failed || state.status === "failed", retry };
}
