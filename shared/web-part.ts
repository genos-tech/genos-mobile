/**
 * The contract between the app and a web part shown inside it (the note editor, screens that are
 * not built for phones). The web app uses the same types.
 *
 * A web part gets the short-lived access token at most. The renewal token never leaves the app.
 */
import { GENOS_WEB_HOST } from "./links";
import { isViewChoice, LONGEST_CHOICE } from "./view-choices";
import { BOOT_PATH, CODE_PATH } from "./web-code";

export type WebPartSource =
    /** A page of the Genos web app, by path; see `web-address.ts`. */
    | { kind: "page"; path: string }
    /** A page that ships inside the app. */
    | { kind: "bundled"; html: string };

/** One action of a page, drawn by the app in its own top bar. */
export interface BarItem {
    id: string;
    /** In the person's language. */
    label: string;
    /** A name the app knows a symbol for; an unknown one has no symbol. */
    icon: string;
    /** A view that is switched on. */
    on?: boolean;
    danger?: boolean;
    disabled?: boolean;
    /** A count on a button. */
    badge?: number;
}

/** What the app's top bar holds for a page: a title (empty leaves the app's own), buttons, and
 *  the sections of the "more" menu. */
export interface Bar {
    title: string;
    buttons: BarItem[];
    menu: BarItem[][];
}

/** Everything a web part may ask of the app. Anything else is ignored. */
export type FromWeb =
    | { type: "ready" }
    /** What the person opened the page for is on the screen. */
    | { type: "drawn" }
    /** A note page asks for the phone's copy of the note (`kept-web.ts`). */
    | { type: "copy-wanted" }
    /** That copy is drawn over the page that loads. */
    | { type: "copy-shown" }
    /** What the page was opened for could not be fetched. */
    | { type: "load-failed" }
    /** The person wrote in the page. */
    | { type: "edited" }
    | { type: "need-token" }
    | { type: "open-link"; url: string }
    | { type: "close" }
    /** The person left a team or deleted the account there. The app asks the server itself. */
    | { type: "account-changed" }
    /** The page has no header of its own: the app's bar shows this (only asked for by `bar=1`). */
    | { type: "bar"; bar: Bar }
    /** A Genos address to copy: a tap in the app's bar gives the page no clipboard. */
    | { type: "copy-link"; url: string }
    /** A view choice to keep for the next opening; null: it was taken away (`view-choices.ts`). */
    | { type: "view-choice"; key: string; value: string | null }
    /** The page before the web app asks for the stored code (`web-code.ts`). */
    | { type: "code-wanted" }
    /** The code files the view has, for the app to keep. */
    | { type: "code-list"; paths: string[] };

/** Everything the app tells a web part. */
export type ToWeb =
    | { type: "token"; accessToken: string }
    /** None can be had now (offline, or the server has trouble): ask again later. */
    | { type: "token-unavailable" }
    /** A button or menu line of the bar was tapped. */
    | { type: "bar-action"; id: string };

const LONGEST_MESSAGE = 4_096;
/** A bar carries the words of a whole menu. */
const LONGEST_BAR = 8_192;
/** A list of a few hundred file names. */
const LONGEST_LIST = 65_536;
const LONGEST_LABEL = 200;
/** More than a phone's bar and menu can sensibly hold. */
const MOST_BUTTONS = 3;
const MOST_ITEMS = 40;

const text = (value: unknown): value is string =>
    typeof value === "string" && value.length <= LONGEST_LABEL;

function readItem(value: unknown): BarItem | null {
    if (!value || typeof value !== "object") return null;
    const { id, label, icon, on, danger, disabled, badge } = value as Record<string, unknown>;
    if (!text(id) || !id || !text(label) || !text(icon)) return null;
    return {
        id,
        label,
        icon,
        ...(on === true && { on }),
        ...(danger === true && { danger }),
        ...(disabled === true && { disabled }),
        ...(typeof badge === "number" && Number.isInteger(badge) && badge > 0 && { badge }),
    };
}

/** All of the items, or null when one of them is not one. */
function readItems(value: unknown, most: number): BarItem[] | null {
    if (!Array.isArray(value) || value.length > most) return null;
    const items = value.map(readItem);
    return items.every((item) => item !== null) ? items : null;
}

function readBar({ title, buttons, menu }: Record<string, unknown>): Bar | null {
    const shown = readItems(buttons, MOST_BUTTONS);
    if (!text(title) || !shown || !Array.isArray(menu) || menu.length > MOST_ITEMS) return null;
    const sections = menu.map((section) => readItems(section, MOST_ITEMS));
    if (!sections.every((section) => section !== null)) return null;
    if (sections.flat().length > MOST_ITEMS) return null;
    return { title, buttons: shown, menu: sections };
}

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

/** Whether this is the page that is given the code, and no other page of the site. */
export const isBootPage = (url: string): boolean =>
    url === pageUrl(BOOT_PATH) || url.startsWith(`${pageUrl(BOOT_PATH)}?`);

/** Frames without an address of their own, such as a page shown in a sandboxed `srcdoc`. */
export const isInlineFrame = (url: string) => url === "about:blank" || url === "about:srcdoc";

/** A note that is a page of its own. genos-api serves it, and the editor shows it in a frame. */
export const isNoteFrame = (url: string, api: string | null) =>
    api !== null && url.startsWith(`${api}/h/`);

export function parseFromWeb(data: unknown): FromWeb | null {
    if (typeof data !== "string" || data.length > LONGEST_LIST) return null;
    let value: unknown;
    try {
        value = JSON.parse(data);
    } catch {
        return null;
    }
    if (!value || typeof value !== "object") return null;
    const { type, url } = value as Record<string, unknown>;
    const longest =
        type === "code-list"
            ? LONGEST_LIST
            : type === "bar" || type === "view-choice"
              ? LONGEST_BAR
              : null;
    if (data.length > (longest ?? LONGEST_MESSAGE)) return null;
    if (type === "view-choice") {
        const { key, value: chosen } = value as Record<string, unknown>;
        const taken =
            typeof key === "string" &&
            isViewChoice(key) &&
            (chosen === null || (typeof chosen === "string" && chosen.length <= LONGEST_CHOICE));
        return taken ? { type, key, value: chosen } : null;
    }
    if (
        type === "ready" ||
        type === "drawn" ||
        type === "copy-wanted" ||
        type === "copy-shown" ||
        type === "load-failed" ||
        type === "edited" ||
        type === "need-token" ||
        type === "close" ||
        type === "account-changed" ||
        type === "code-wanted"
    ) {
        return { type };
    }
    if (type === "code-list") {
        const { paths } = value as { paths?: unknown };
        if (!Array.isArray(paths)) return null;
        return {
            type,
            paths: paths.filter((path) => typeof path === "string" && CODE_PATH.test(path)),
        };
    }
    if (type === "open-link" && typeof url === "string") return { type, url };
    // Only an address of Genos itself goes to the clipboard.
    if (type === "copy-link" && typeof url === "string") {
        return url.startsWith(pageUrl("/")) ? { type, url } : null;
    }
    if (type === "bar") {
        const bar = readBar(value as Record<string, unknown>);
        return bar && { type, bar };
    }
    return null;
}
