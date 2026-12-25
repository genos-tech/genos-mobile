/**
 * The contract between the app and a web part shown inside it (the note editor, screens that are
 * not built for phones). The web app uses the same types.
 *
 * A web part gets the short-lived access token at most. The renewal token never leaves the app.
 */
import { GENOS_WEB_HOST } from "./links";

export type WebPartSource =
    /** A page of the Genos web app, by path; see `web-address.ts`. */
    | { kind: "page"; path: string }
    /** A page that ships inside the app. */
    | { kind: "bundled"; html: string };

/** Everything a web part may ask of the app. Anything else is ignored. */
export type FromWeb =
    | { type: "ready" }
    /** What the person opened the page for is on the screen. Only timed. */
    | { type: "drawn" }
    | { type: "need-token" }
    | { type: "open-link"; url: string }
    | { type: "close" }
    /** The person left a team or deleted the account there. The app asks the server itself. */
    | { type: "account-changed" };

/** Everything the app tells a web part. */
export type ToWeb =
    | { type: "token"; accessToken: string }
    /** None can be had now (offline, or the server has trouble): ask again later. */
    | { type: "token-unavailable" };

const LONGEST_MESSAGE = 4_096;

export function pageUrl(path: string): string {
    return `https://${GENOS_WEB_HOST}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The pages of the site that are the workspace. Its public pages are not part of the app. */
export const WORKSPACE_PATH = /^\/(app|workspace)([/?#]|$)/;

/** Whether the web view may show this address, for the part it was opened with. */
export function isAllowedAddress(url: string, source: WebPartSource): boolean {
    if (source.kind === "bundled") return url === "about:blank";
    const origin = `https://${GENOS_WEB_HOST}`;
    return url.startsWith(`${origin}/`) && WORKSPACE_PATH.test(url.slice(origin.length));
}

/** Frames without an address of their own, such as a page shown in a sandboxed `srcdoc`. */
export const isInlineFrame = (url: string) => url === "about:blank" || url === "about:srcdoc";

/** A note that is a page of its own. genos-api serves it, and the editor shows it in a frame. */
export const isNoteFrame = (url: string, api: string | null) =>
    api !== null && url.startsWith(`${api}/h/`);

export function parseFromWeb(data: unknown): FromWeb | null {
    if (typeof data !== "string" || data.length > LONGEST_MESSAGE) return null;
    let value: unknown;
    try {
        value = JSON.parse(data);
    } catch {
        return null;
    }
    if (!value || typeof value !== "object") return null;
    const { type, url } = value as Record<string, unknown>;
    if (
        type === "ready" ||
        type === "drawn" ||
        type === "need-token" ||
        type === "close" ||
        type === "account-changed"
    ) {
        return { type };
    }
    if (type === "open-link" && typeof url === "string") return { type, url };
    return null;
}
