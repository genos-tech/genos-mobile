/**
 * Comments typed in a notification that Genos does not have yet, for the task they belong to.
 * They are kept by the phone (`modules/genos-push`); this is what the last look there found.
 */
import { useMemo, useSyncExternalStore } from "react";

import { pushReplies, type WaitingReply } from "@/platform/push-replies";
import { draftPlain } from "@shared/rich";

let waiting: WaitingReply[] = [];
/** The person took these away, perhaps while they were being tried. */
const taken = new Set<string>();
const listeners = new Set<() => void>();

export function setWaitingComments(replies: WaitingReply[]): void {
    const kept = replies.filter(({ id }) => !taken.has(id));
    if (!kept.length && !waiting.length) return;
    waiting = kept;
    for (const listener of listeners) listener();
}

/** Takes one off the phone: it is not sent any more. */
export async function takeWaitingComment(id: string): Promise<void> {
    taken.add(id);
    setWaitingComments(waiting);
    await pushReplies.take(id);
}

interface Drafts {
    get(): { drafts: Record<string, string> };
    saveDraft(key: string, text: string): Promise<unknown>;
}

/** Puts a text into the task's comment field, after what is half written there. */
export async function toCommentField(chats: Drafts, taskId: string, text: string): Promise<void> {
    const key = `task:${taskId}`;
    const written = draftPlain(chats.get().drafts[key] ?? "");
    await chats.saveDraft(key, [written, text].filter(Boolean).join("\n"));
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
