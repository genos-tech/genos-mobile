import { useCallback, useEffect, useRef, useState } from "react";

import { useDataState } from "@/features/data/data";
import { log } from "@/platform/log";
import { ApiError } from "@shared/api";
import type { Gif } from "@shared/gif";

export type GifProblem = "not-set-up" | "offline" | "failed";

interface Found {
    query: string;
    gifs: Gif[];
    next: string;
    problem: GifProblem | null;
}

/** A moment without typing before the server is asked. */
export const TYPING_MS = 300;

function problemOf(error: unknown): GifProblem {
    if (error instanceof ApiError) {
        if (error.status === 503) return "not-set-up";
        if (error.kind === "offline") return "offline";
    }
    log.warn("gif.search_failed", { name: (error as Error).name });
    return "failed";
}

/** What the server has for a search: without words, what is popular now. */
export function useGifSearch(typed: string) {
    const state = useDataState();
    const search = state.status === "ready" ? state.data.gifs : null;
    const query = typed.trim();
    const [found, setFound] = useState<Found | null>(null);
    const [attempt, setAttempt] = useState(0);
    /** Of the next page that is on its way. */
    const asking = useRef<string | null>(null);
    useEffect(() => {
        if (!search) return;
        let here = true;
        const timer = setTimeout(
            () => {
                search(query).then(
                    ({ gifs, next }) => here && setFound({ query, gifs, next, problem: null }),
                    (error: unknown) => {
                        const problem = problemOf(error);
                        if (here) setFound({ query, gifs: [], next: "", problem });
                    }
                );
            },
            query ? TYPING_MS : 0
        );
        return () => {
            here = false;
            clearTimeout(timer);
        };
    }, [search, query, attempt]);

    const loading = found?.query !== query;
    const more = useCallback(() => {
        if (!search || !found || loading || !found.next) return;
        const key = `${found.query}\n${found.next}`;
        if (asking.current === key) return;
        asking.current = key;
        search(found.query, found.next).then(
            ({ gifs, next }) =>
                setFound((now) => {
                    if (now !== found) return now;
                    const had = new Set(now.gifs.map((gif) => gif.id));
                    const added = gifs.filter((gif) => !had.has(gif.id));
                    return { ...now, gifs: [...now.gifs, ...added], next };
                }),
            (error: unknown) => {
                problemOf(error);
                // Asked again when the end comes into view again.
                asking.current = null;
            }
        );
    }, [search, found, loading]);

    return {
        /** Those of the last answer, also while the next one is on its way. */
        gifs: found?.gifs ?? [],
        loading,
        problem: loading ? null : (found?.problem ?? null),
        more,
        retry: () => {
            setFound(null);
            setAttempt((count) => count + 1);
        },
    };
}
