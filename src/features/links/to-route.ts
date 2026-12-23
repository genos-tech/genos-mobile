import type { AppLink } from "@shared/links";

/** The app route for a parsed link. Keep in step with the files in `src/app`. */
export function toRoute(link: AppLink): string {
    switch (link.screen) {
        case "chats":
            return "/";
        case "inbox":
        case "tasks":
        case "notes":
            return `/${link.screen}`;
        case "chat": {
            const query = [
                link.threadId && `threadId=${link.threadId}`,
                link.messageId && `messageId=${link.messageId}`,
            ].filter(Boolean);
            return `/chat/${link.id}${query.length ? `?${query.join("&")}` : ""}`;
        }
        case "task":
        case "note":
            return `/${link.screen}/${link.id}`;
    }
}
