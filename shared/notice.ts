/** The lines Genos itself writes into a chat. They are stored in English, so each reader's app says
 * them in its own language. Only a message with no sender is one: nobody can write one by hand. */
import { format } from "./format";

export interface NoticeWords {
    /** "{rule}" */
    movedTask: string;
    movedMilestone: string;
    /** "{task}" */
    closedTask: string;
}

/** The words, and the task they are about when it can be opened. Null for any other message. */
export function noticeOf(
    message: Record<string, unknown>,
    words: NoticeWords
): { text: string; taskId: string | null } | null {
    if (message.sender) return null;
    const meta = (message.metadata ?? {}) as Record<string, unknown>;
    if (meta.systemNotice === "task_moved_by_rule" && typeof meta.ruleName === "string") {
        const template = meta.movedMilestone === true ? words.movedMilestone : words.movedTask;
        return {
            text: format(template, { rule: meta.ruleName }),
            taskId: typeof meta.movedTaskId === "number" ? String(meta.movedTaskId) : null,
        };
    }
    if (meta.systemNotice === "task_closed" && typeof meta.closedTaskDisplayId === "string") {
        return {
            text: format(words.closedTask, { task: meta.closedTaskDisplayId }),
            taskId: null,
        };
    }
    return null;
}
