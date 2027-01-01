/**
 * What a task's page leaves out until it is asked for: the finished tasks under it and the older
 * comments. Both are on the device with the page, so they open without a connection too. What the
 * person chose lasts as long as this screen.
 */
import { useMemo, useState } from "react";

import { ACTIVE, type TaskComment, type TaskRow } from "@shared/task-server";

const NONE: TaskRow[] = [];

/** How many comments an opened task shows. */
export const NEWEST = 5;
/** New ones are added below them, up to this many; then the oldest go back to the others. */
export const MOST_NEWEST = 10;

export function useFolds(
    children: readonly TaskRow[] | undefined,
    comments: readonly TaskComment[] | undefined,
    /** The comment that a link leads to. */
    commentId: string | undefined
) {
    const [closed, setClosed] = useState(false);
    const tasks = useMemo(() => {
        const open = (children ?? []).filter((child) => ACTIVE.includes(child.status));
        const finished = (children ?? []).filter((child) => !ACTIVE.includes(child.status));
        return { open, finished };
    }, [children]);

    const count = comments?.length ?? 0;
    const newest = Math.max(0, count - NEWEST);
    // The first one shown stays while others are written, so nothing moves away while it is read.
    const [from, setFrom] = useState<number | null>(null);
    if (from === null && comments?.length) setFrom(comments[newest]!.id);
    const at = comments?.findIndex(({ id }) => id === from) ?? -1;
    const older = at < 0 ? newest : Math.max(at, count - MOST_NEWEST);

    const [chosen, setChosen] = useState<boolean | null>(null);
    const target = commentId ? (comments?.findIndex(({ id }) => `${id}` === commentId) ?? -1) : -1;
    // A link to an older one opens them.
    const earlier = chosen ?? (target >= 0 && target < older);

    return {
        /** The tasks under it that are not finished, and the finished ones once they are shown. */
        open: tasks.open,
        shownFinished: closed ? tasks.finished : NONE,
        finished: tasks.finished.length,
        closed,
        toggleClosed: () => setClosed((now) => !now),
        /** How many comments come before the newest ones. */
        older,
        earlier,
        toggleEarlier: () => setChosen(!earlier),
    };
}
