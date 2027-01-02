/**
 * What the person's own AI app did for them, as a sentence. The server sends facts, never words;
 * the rules and the words are the web client's.
 */
import { clip, format } from "./format";

export interface AiAppWords {
    withApp: string;
    createdTask: string;
    createdTasks: string;
    createdMilestone: string;
    createdMilestoneWithTasks: string;
    createdNote: string;
    editedNote: string;
    createdTodo: string;
    statusTask: string;
    statusTasks: string;
    statusTasksMixed: string;
    statusMilestone: string;
    commented: string;
    commentedNote: string;
    deletedComment: string;
    deletedTask: string;
    deletedNote: string;
    deletedMilestone: string;
    deletedTodo: string;
    sharedNote: string;
    unsharedNote: string;
    projectMemberAdded: string;
    projectMemberRole: string;
    projectMemberRemoved: string;
    refusalBurst: string;
    appConnected: string;
    apiKeyCreated: string;
    keyLeaked: string;
    fallback: string;
}

type Row = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const path = (value: unknown): string | null => {
    const at = text(value);
    return at.startsWith("/") && !at.startsWith("//") ? at : null;
};
const firstItem = (meta: Row): Row =>
    (Array.isArray(meta.items) && (meta.items[0] as Row | null)) || {};

function sentence(meta: Row, words: AiAppWords): string {
    const item = firstItem(meta);
    const displayId = text(item.displayId);
    // A thing by its title; a task by its number when there is none.
    const name = clip(text(item.title), 48) || displayId;
    const count = typeof meta.count === "number" ? meta.count : 1;
    const status = text(meta.status);
    const { action } = meta;
    const fill = (template: string, values: Record<string, string | number> = { name }) =>
        format(template, values);
    switch (`${text(meta.verb)}:${text(meta.kind)}`) {
        case "created:task":
            return count > 1 ? fill(words.createdTasks, { count }) : fill(words.createdTask);
        case "created:milestone":
            return typeof meta.taskCount === "number" && meta.taskCount
                ? fill(words.createdMilestoneWithTasks, { name, taskCount: meta.taskCount })
                : fill(words.createdMilestone);
        case "created:note":
            return fill(words.createdNote);
        case "created:todo":
            return fill(words.createdTodo);
        case "edited:note":
            return fill(words.editedNote);
        case "status:milestone":
            return fill(words.statusMilestone, { name, status });
        case "status:task":
            if (count > 1) {
                return status
                    ? fill(words.statusTasks, { count, status })
                    : fill(words.statusTasksMixed, { count });
            }
            return status ? fill(words.statusTask, { name, status }) : words.fallback;
        case "commented:note":
            return fill(words.commentedNote);
        case "commented:comment":
            return fill(words.commented, { name });
        case "deleted:task":
            return fill(words.deletedTask);
        case "deleted:comment":
            return fill(words.deletedComment, { name });
        case "deleted:note":
            return fill(words.deletedNote);
        case "deleted:milestone":
            return fill(words.deletedMilestone);
        case "deleted:todo":
            return fill(words.deletedTodo);
        case "sharing:note":
            return action === "unshare" ? words.unsharedNote : words.sharedNote;
        case "members:project":
            return fill(
                action === "remove"
                    ? words.projectMemberRemoved
                    : action === "set_role"
                      ? words.projectMemberRole
                      : words.projectMemberAdded
            );
        case "refused:burst":
            return words.refusalBurst;
        case "connected:app":
            return action === "api_key" ? words.apiKeyCreated : words.appConnected;
        default:
            return words.fallback;
    }
}

const appOf = (meta: Row) => text(meta.app) || "AI";

/** The same, in three parts: the name of the app stands out in it as a person's does. */
export function aiAppSentence(
    meta: Row,
    words: AiAppWords
): { before: string; name: string; after: string } {
    const whole = aiAppHeadline(meta, words);
    const name = appOf(meta);
    // Arabic has a mark for its direction in front of the name.
    const [before = ""] = words.withApp.split("{app}");
    return whole !== words.keyLeaked && whole.startsWith(before + name)
        ? { before, name, after: whole.slice(before.length + name.length) }
        : { before: whole, name: "", after: "" };
}

function aiAppHeadline(meta: Row, words: AiAppWords): string {
    // Of the key, which has no app in front of it.
    if (meta.verb === "revoked" && meta.kind === "app" && meta.action === "leaked_key") {
        return words.keyLeaked;
    }
    return format(words.withApp, { app: appOf(meta), sentence: sentence(meta, words) });
}

/** The web address of what it is about, or null when there is nothing left to open. */
export function aiAppPath(meta: Row): string | null {
    const item = firstItem(meta);
    const deleted = meta.verb === "deleted";
    const task =
        typeof item.projectId === "number" && typeof item.taskId === "number"
            ? `/workspace/tasks/project/${item.projectId}/task/${item.taskId}`
            : null;
    switch (meta.kind) {
        // A deleted task keeps its row, so it still opens (MIP-4324).
        case "task":
            return task;
        case "comment": {
            const comment = item.commentId ?? item.id;
            return task && !deleted && typeof comment === "number"
                ? `${task}/comment/${comment}`
                : task;
        }
        case "milestone":
            return !deleted && typeof item.projectId === "number" && typeof item.id === "number"
                ? `/workspace/tasks/project/${item.projectId}/milestone/${item.id}`
                : null;
        case "note":
            return deleted ? null : path(meta.url);
        case "todo":
            return (!deleted && path(item.url)) || "/workspace/todo";
        default:
            return null;
    }
}
