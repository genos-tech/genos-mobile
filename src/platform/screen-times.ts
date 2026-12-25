/**
 * How long a page of the web app takes to show, for the phone's console: the kind of screen and
 * milliseconds since it was opened. No address, no id, nothing of the person.
 */
import { useCallback, useEffect, useRef } from "react";

import { log } from "./log";

const KINDS: [RegExp, string][] = [
    [/[?&]view=description/, "DESCRIPTION"],
    [/[?&]view=board/, "BOARD"],
    [/\/workspace\/notes\//, "NOTE"],
    [/\/workspace\/settings/, "SETTINGS"],
    [/\/workspace\/tasks\/project\//, "PROJECT"],
    [/\/workspace\/tasks/, "DASHBOARD"],
];

export const kindOf = (path: string): string =>
    KINDS.find(([pattern]) => pattern.test(path))?.[1] ?? "OTHER";

/** `path` null: not a page of the web app, so nothing is written. `life` goes up on a rebuild. */
export function useScreenTimes(path: string | null, life: number) {
    const opened = useRef(0);
    const view = path === null ? null : kindOf(path);
    useEffect(() => {
        if (view === null) return;
        opened.current = Date.now();
        log.timing("web_screen.opened", { view });
    }, [view, life]);
    return useCallback(
        (event: string) => {
            if (view !== null) log.timing(event, { view, ms: Date.now() - opened.current });
        },
        [view]
    );
}
