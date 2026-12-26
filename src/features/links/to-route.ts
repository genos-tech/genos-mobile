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
        case "tasks":
        case "notes":
            return `/${link.screen}`;
        case "settings":
            return withQuery("/settings", { tab: link.tab });
        case "chat": {
            const { id, threadId, messageId, commentId } = link;
            if (!threadId) return withQuery(`/chat/${id}`, { messageId, commentId });
            // The website names the thread of a task by the task's number, and every other thread by
            // its first message.
            if (commentId || /^\d+$/.test(threadId)) {
                return withQuery(`/task/${threadId}`, { commentId });
            }
            // A link of the website counts its messages in another way, so its number is left out.
            const at = messageId && !/^\d+$/.test(messageId) ? messageId : undefined;
            return withQuery(`/chat/${id}/thread/${threadId}`, { messageId: at });
        }
        case "task":
            return withQuery(`/task/${link.id}`, { commentId: link.commentId });
        case "note":
            return withQuery(`/note/${link.id}`, { kind: link.kind });
    }
}
