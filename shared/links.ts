/**
 * Where a Genos link leads. One parser for the addresses the web app writes
 * (`https://genosai.dev/workspace/...`) and the app's own `genos://...` links.
 *
 * A link only ever opens a screen. It never signs in, sends or changes anything, and every id is
 * checked before it is used.
 */
import type { Message } from "./messages";

export const GENOS_WEB_HOST = "genosai.dev";

/** Note ids are only unique within their kind, so a note link always carries it. */
export type NoteKind = "personal" | "task" | "chat";

export type AppLink =
    | { screen: "chats" | "notes" }
    // Without a view, the Inbox opens as it would by hand.
    | { screen: "inbox"; view?: "agents" | "updates" }
    /** The tasks, or the person's own to-dos in the same tab. */
    | { screen: "tasks"; part?: "todo" }
    | { screen: "todo"; id: string }
    /** Ask Genos, on one of its conversations. */
    | { screen: "ask"; session?: string }
    /** The settings, on one of their tabs. */
    | { screen: "settings"; tab?: string }
    | { screen: "chat"; id: string; threadId?: string; messageId?: string; commentId?: string }
    /** `projectId`, here and below: as the website's address says it. It tells the team. */
    | { screen: "task"; id: string; commentId?: string; projectId?: string }
    | { screen: "note"; id: string; kind: NoteKind; projectId?: string }
    | { screen: "project"; id: string }
    /** To a team, or to a project as a guest. Whoever has the token and its address can take it. */
    | { screen: "invitation"; token: string }
    /** A person, or the people a group such as "@design" stands for. `name` is what is known. */
    | { screen: "person" | "group"; id: string; name?: string };

const ID = /^[A-Za-z0-9-]{1,64}$/;
const TOKEN = /^[A-Za-z0-9_-]{1,200}$/;
const APP_SCHEMES = ["genos:", "genos-dev:"];
const NOTE_KINDS: readonly unknown[] = ["personal", "task", "chat"];

export const isNoteKind = (value: unknown): value is NoteKind => NOTE_KINDS.includes(value);

/** The kinds of chat as the web app writes them in an address. */
const CHAT_PATHS: Record<number, string> = { 1: "dm", 2: "gm", 3: "pm", 4: "mdm" };
const PROJECT_CHAT = 3;

/**
 * The website's address of a message where it is read: in its chat, or with `thread` in its thread,
 * where the thread's first message leads to the thread itself. `thread.taskId` is that message's
 * task: a project chat's threads are addressed by it on the website.
 */
export function messageLink(
    message: Message,
    chat: { kind: number } | null,
    thread: { [field: string]: unknown } | null
): string {
    const site = `https://${GENOS_WEB_HOST}/workspace`;
    const { channelId, isThreadReply, threadRootId, id } = message;
    const kind = Number(message.channelKind ?? chat?.kind);
    const path = CHAT_PATHS[kind];
    if (!path) return `${site}/chat`;
    const base = `${site}/chat/${path}/${channelId}`;
    // By its id: a number in a project chat's address is read as a task's.
    if (!thread) return `${base}/message/${id}`;
    const root = isThreadReply && threadRootId ? String(threadRootId) : id;
    const { taskId } = thread;
    const part = kind === PROJECT_CHAT && taskId != null && taskId !== "" ? String(taskId) : root;
    return `${base}/thread/${part}${root === id ? "" : `/message/${id}`}`;
}

/** The address a to-do or a task keeps of the message it came from. A task card leads to its task. */
export function messageAddress(
    message: Message,
    chat: { kind: number; projectId?: unknown } | null
): string {
    const { isThreadReply, taskId } = message;
    if (taskId != null && !isThreadReply && typeof chat?.projectId === "number") {
        return `https://${GENOS_WEB_HOST}/workspace/tasks/project/${chat.projectId}/task/${String(taskId)}`;
    }
    return messageLink(message, chat, isThreadReply ? {} : null);
}

const isId = (value: string | undefined): value is string => !!value && ID.test(value);
const isNumber = (value: string | undefined): value is string => /^\d+$/.test(value ?? "");
const split = (path: string) => path.split("/").filter(Boolean);

type Address = { parts: string[]; query: string; web: boolean };

/** The parts of an accepted address, or null for any other site or scheme. */
function read(url: string): Address | null {
    const match = /^(?:([a-z][a-z0-9+.-]*:)\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?/i.exec(url);
    if (!match) return null;
    const [, scheme, authority = "", path = "", query = ""] = match;
    if (!scheme) {
        // A bare path, as the router passes it on.
        return path.startsWith("/") ? { parts: split(path), query, web: false } : null;
    }
    if (scheme.toLowerCase() === "https:") {
        return authority.toLowerCase() === GENOS_WEB_HOST
            ? { parts: split(path), query, web: true }
            : null;
    }
    // In `genos://task/5` the first part sits where a host would.
    return APP_SCHEMES.includes(scheme.toLowerCase())
        ? { parts: split(`${authority}${path}`), query, web: false }
        : null;
}

/** One checked id from a query string. */
function param(query: string, name: string): string | undefined {
    const value = new RegExp(`[?&]${name}=([^&]*)`).exec(query)?.[1];
    return isId(value) ? value : undefined;
}

export function parseLink(url: string): AppLink | null {
    const address = read(url);
    if (!address) return null;
    const { parts, query, web } = address;
    if (parts[0] === "workspace") return parseWeb(parts.slice(1), query);
    if (parts.length === 1 && parts[0] === "accept-invite") {
        const token = /[?&]token=([^&]*)/.exec(query)?.[1] ?? "";
        return TOKEN.test(token) ? { screen: "invitation", token } : null;
    }
    // Other pages of the site (the public pages) are not screens of the app.
    if (web) return parts.length === 0 ? { screen: "chats" } : null;

    const [first, id] = parts;
    if (first === undefined) return { screen: "chats" };
    if (first === "inbox" || first === "tasks" || first === "notes" || first === "chats") {
        return parts.length === 1 ? { screen: first } : null;
    }
    if (parts.length !== 2 || !isId(id)) return null;
    const commentId = param(query, "commentId");
    if (first === "chat") {
        const threadId = param(query, "threadId");
        const messageId = param(query, "messageId");
        return {
            screen: "chat",
            id,
            ...(threadId && { threadId }),
            ...(messageId && { messageId }),
            ...(commentId && { commentId }),
        };
    }
    if (first === "task") return { screen: "task", id, ...(commentId && { commentId }) };
    if (first === "todo") return isNumber(id) ? { screen: "todo", id } : null;
    if (first === "note") {
        const kind = param(query, "kind");
        return isNoteKind(kind) ? { screen: "note", id, kind } : null;
    }
    return null;
}

/** The web app's routes under `/workspace`. */
function parseWeb(parts: string[], query: string): AppLink | null {
    const [area, ...rest] = parts;
    const after = (name: string) => {
        const at = rest.indexOf(name);
        const value = at < 0 ? undefined : rest[at + 1];
        return isId(value) ? value : undefined;
    };
    switch (area) {
        case "chat": {
            const [, id] = rest; // rest[0] is the kind: dm, gm, pm, mdm
            if (!isId(id)) return { screen: "chats" };
            const threadId = after("thread");
            const messageId = after("message");
            const commentId = after("comment");
            return {
                screen: "chat",
                id,
                ...(threadId && { threadId }),
                ...(messageId && { messageId }),
                ...(commentId && { commentId }),
            };
        }
        case "tasks": {
            // A milestone has no screen of its own yet: its link opens the tasks.
            const id = after("task");
            const commentId = after("comment");
            const projectId = after("project");
            if (id) {
                return {
                    screen: "task",
                    id,
                    ...(commentId && { commentId }),
                    ...(projectId && { projectId }),
                };
            }
            const project = rest.length === 2 ? projectId : undefined;
            return project ? { screen: "project", id: project } : { screen: "tasks" };
        }
        case "notes": {
            const [section, second] = rest;
            if (section === "my" || section === "shared" || section === "team") {
                return isId(second)
                    ? { screen: "note", id: second, kind: "personal" }
                    : { screen: "notes" };
            }
            const id = after("note");
            if (!id || (section !== "task" && section !== "chat")) return { screen: "notes" };
            const projectId = section === "task" ? after("project") : undefined;
            return { screen: "note", id, kind: section, ...(projectId && { projectId }) };
        }
        case "todo": {
            const id = after("item");
            return isNumber(id) ? { screen: "todo", id } : { screen: "tasks", part: "todo" };
        }
        case "inbox": {
            const [part] = rest;
            if (part === "agents") return { screen: "inbox", view: "agents" };
            return part === "activities" || part === "requests"
                ? { screen: "inbox", view: "updates" }
                : { screen: "inbox" };
        }
        case "genos": {
            const session = param(query, "session");
            return { screen: "ask", ...(session && { session }) };
        }
        case "settings": {
            const tab = param(query, "tab");
            return { screen: "settings", ...(tab && { tab }) };
        }
        default:
            return null;
    }
}

/** The address of a task that also works for someone without the app. */
export const taskAddress = (projectId: number, taskId: string): string =>
    `https://${GENOS_WEB_HOST}/workspace/tasks/project/${projectId}/task/${taskId}`;

/** The address of one of the person's own to-dos, as the web app writes it. */
export const todoAddress = (day: string, id: string): string =>
    `https://${GENOS_WEB_HOST}/workspace/todo/${day}/item/${id}`;
