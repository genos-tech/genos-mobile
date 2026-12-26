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
            const { threadId, messageId, commentId } = link;
            return withQuery(`/chat/${link.id}`, { threadId, messageId, commentId });
        }
        case "task":
            return withQuery(`/task/${link.id}`, { commentId: link.commentId });
        case "note":
            return withQuery(`/note/${link.id}`, { kind: link.kind });
        case "project":
            return `/project/${link.id}`;
        case "person":
        case "group": {
            const name = link.name && encodeURIComponent(link.name);
            return withQuery(`/${link.screen}/${encodeURIComponent(link.id)}`, { name });
        }
    }
}
