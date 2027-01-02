/**
 * In a project's chat, the tasks an AI app made one after another are shown as one card
 * (`task-run-card.tsx`). The messages stay the rows of the list: the oldest of a run draws the
 * card, and the others draw nothing. The row of the card is then the same one when the app adds a
 * task, and the list does not move away from what is being read.
 */
import { groupReactions } from "@shared/reactions";
import type { Message } from "@shared/messages";
import { writtenBy } from "@shared/via-app";

import { isUnsent, type Item, sentAt } from "./item";

/** Fewer stand as they are: two cards are read as fast as one. */
export const FEWEST_TASKS = 3;
const WINDOW_MS = 10 * 60 * 1000;

export interface TaskRun {
    /** The oldest first. */
    messages: Message[];
    /** The oldest of them starts a day, or the unread messages. */
    startsDay: boolean;
    isNew: boolean;
}

/** Who made it through what, when it is a task that a program made and that can be folded in. */
function makerOf(item: Item): string | null {
    if (isUnsent(item) || item.taskId == null || item.isThreadReply) return null;
    const via = (item.metadata as { via?: { kind?: unknown } | null } | null | undefined)?.via;
    if (!["oauth", "api_key", "agent"].includes(via?.kind as string)) return null;
    // One that somebody reacted to keeps its own place, where the reaction is seen.
    if (groupReactions(item, "").length) return null;
    const sender = (item.sender as { userId?: string } | null)?.userId ?? "";
    return `${sender}:${writtenBy(item.metadata) ?? String(via?.kind)}`;
}

export function taskRuns(
    /** The newest first, as the list has them. */
    items: readonly Item[],
    {
        startsDay,
        newFrom,
        apart,
    }: {
        startsDay: (index: number) => boolean;
        /** Where the unread messages start: a run does not reach over that line. */
        newFrom: string | null | undefined;
        /** One that is shown by itself, such as the one the chat was opened at. */
        apart: (message: Message) => boolean;
    }
): { runs: Map<string, TaskRun>; inside: Set<string> } {
    const runs = new Map<string, TaskRun>();
    const inside = new Set<string>();
    let maker: string | null = null;
    let run: TaskRun | null = null;
    const close = () => {
        if (!run || run.messages.length < FEWEST_TASKS) return;
        runs.set(run.messages[0]!.id, run);
        for (const message of run.messages.slice(1)) inside.add(message.id);
    };
    for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index]!;
        const by = isUnsent(item) || apart(item) ? null : makerOf(item);
        const day = by !== null && startsDay(index);
        const isNew = by !== null && (item as Message).id === newFrom;
        const last = run?.messages[run.messages.length - 1];
        if (
            by !== null &&
            by === maker &&
            !day &&
            !isNew &&
            last &&
            sentAt(item) - sentAt(last) < WINDOW_MS
        ) {
            run!.messages.push(item as Message);
            continue;
        }
        close();
        maker = by;
        run = by === null ? null : { messages: [item as Message], startsDay: day, isNew };
    }
    close();
    return { runs, inside };
}
