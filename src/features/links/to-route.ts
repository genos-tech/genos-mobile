import { isNumber } from "@shared/linked";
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
            return withQuery("/inbox", { view: link.view });
        case "notes":
            return "/notes";
        case "tasks":
            return withQuery("/tasks", { part: link.part });
        case "todo":
            return withQuery("/todo", { id: link.id });
        case "ask":
            return withQuery("/ask", { session: link.session });
        case "settings":
            return withQuery("/settings", { tab: link.tab });
        case "chat": {
            const { threadId, messageId, commentId } = link;
            // A comment in a project chat's thread is the task's, and the thread's number too.
            if (commentId && isNumber(threadId)) return `/task/${threadId}?commentId=${commentId}`;
            if (threadId && !isNumber(threadId) && !isNumber(messageId)) {
                return withQuery(`/chat/${link.id}/thread/${threadId}`, { messageId });
            }
            // The website's numbers are looked up by the chat's screen.
            return withQuery(`/chat/${link.id}`, { threadId, messageId });
        }
        case "task":
            return withQuery(`/task/${link.id}`, { commentId: link.commentId });
        case "note":
            return withQuery(`/note/${link.id}`, { kind: link.kind });
        // Its token is not put in the route: `invitation.ts` has it.
        case "invitation":
            return "/join-team";
        case "project":
            return `/project/${link.id}`;
        case "person":
        case "group": {
            const name = link.name && encodeURIComponent(link.name);
            return withQuery(`/${link.screen}/${encodeURIComponent(link.id)}`, { name });
        }
    }
}
