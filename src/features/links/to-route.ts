import type { AppLink } from "@shared/links";

const withQuery = (path: string, values: Record<string, string | undefined>) => {
    const query = Object.entries(values)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}=${value}`);
    return query.length ? `${path}?${query.join("&")}` : path;
};

/** The app route for a parsed link. Keep in step with the files in `src/app`. */
export function toRoute(link: AppLink): string {
    switch (link.screen) {
        case "chats":
            return "/";
        case "inbox":
        case "notes":
            return `/${link.screen}`;
        case "tasks":
            return withQuery("/tasks", { part: link.part });
        case "todo":
            return withQuery("/todo", { id: link.id });
        case "settings":
            return withQuery("/settings", { tab: link.tab });
        case "chat": {
            const { threadId, messageId, commentId } = link;
            const isNumber = /^\d+$/.test(threadId ?? "");
            // In the thread of a task the website names the task, and in every other one the message.
            if (threadId && isNumber && commentId)
                return withQuery(`/task/${threadId}`, { commentId });
            if (threadId && !isNumber) {
                return withQuery(`/chat/${link.id}/thread/${threadId}`, {
                    messageId: messageId ?? commentId,
                });
            }
            return withQuery(`/chat/${link.id}`, { threadId, messageId, commentId });
        }
        case "task":
            return withQuery(`/task/${link.id}`, { commentId: link.commentId });
        case "note":
            return withQuery(`/note/${link.id}`, { kind: link.kind });
    }
}
