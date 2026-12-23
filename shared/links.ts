/**
 * Where a Genos link leads. One parser for the addresses the web app writes
 * (`https://genosai.dev/workspace/...`) and the app's own `genos://...` links.
 *
 * A link only ever opens a screen. It never signs in, sends or changes anything, and every id is
 * checked before it is used.
 */
export const GENOS_WEB_HOST = "genosai.dev";

export type AppLink =
    | { screen: "chats" | "inbox" | "tasks" | "notes" }
    | { screen: "chat"; id: string; threadId?: string; messageId?: string }
    | { screen: "task"; id: string }
    | { screen: "note"; id: string };

const ID = /^[A-Za-z0-9-]{1,64}$/;
const APP_SCHEMES = ["genos:", "genos-dev:"];

const isId = (value: string | undefined): value is string => !!value && ID.test(value);

/** Path segments of an accepted address, or null for any other site or scheme. */
function segmentsOf(url: string): string[] | null {
    const match = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)/i.exec(url);
    if (!match) {
        // A bare path, as the router passes it on.
        return url.startsWith("/") ? split(url.replace(/[?#].*$/, "")) : null;
    }
    const [, scheme = "", authority = "", path = ""] = match;
    const lower = scheme.toLowerCase();
    if (lower === "https:") {
        return authority.toLowerCase() === GENOS_WEB_HOST ? split(path) : null;
    }
    // In `genos://task/5` the first part sits where a host would.
    return APP_SCHEMES.includes(lower) ? split(`${authority}${path}`) : null;
}

const split = (path: string) => path.split("/").filter(Boolean);

export function parseLink(url: string): AppLink | null {
    const parts = segmentsOf(url);
    if (!parts) return null;
    if (parts[0] === "workspace") return parseWeb(parts.slice(1));

    const [first, id] = parts;
    if (first === undefined) return { screen: "chats" };
    if (first === "inbox" || first === "tasks" || first === "notes" || first === "chats") {
        return parts.length === 1 ? { screen: first } : null;
    }
    if ((first === "chat" || first === "task" || first === "note") && isId(id)) {
        return parts.length === 2 ? { screen: first, id } : null;
    }
    return null;
}

/** The web app's routes under `/workspace`. */
function parseWeb(parts: string[]): AppLink | null {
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
            return {
                screen: "chat",
                id,
                ...(threadId && { threadId }),
                ...(messageId && { messageId }),
            };
        }
        case "tasks": {
            const id = after("task");
            return id ? { screen: "task", id } : { screen: "tasks" };
        }
        case "notes": {
            const id = after("note") ?? after("my");
            return id ? { screen: "note", id } : { screen: "notes" };
        }
        case "inbox":
            return { screen: "inbox" };
        default:
            return null;
    }
}
