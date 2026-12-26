/**
 * Comments typed in a notification that Genos does not have yet, for the task they belong to.
 * They are kept by the phone (`modules/genos-push`); this is what the last look there found.
 */
import { useMemo, useSyncExternalStore } from "react";

import type { WaitingReply } from "@/platform/push-replies";

let waiting: WaitingReply[] = [];
const listeners = new Set<() => void>();

export function setWaitingComments(replies: WaitingReply[]): void {
    if (!replies.length && !waiting.length) return;
    waiting = replies;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** Those of one task, the earliest first. */
export function useWaitingComments(taskId: string): WaitingReply[] {
    const all = useSyncExternalStore(subscribe, () => waiting);
    return useMemo(() => all.filter((one) => one.task === taskId), [all, taskId]);
}
