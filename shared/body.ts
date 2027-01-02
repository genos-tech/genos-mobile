/**
 * Reads a message body: the web editor's block format. It comes from other people and from older
 * versions, so anything can be missing or unknown, and nothing here throws.
 */
import { AI_APP_ID } from "./ai-asks";
import type { Target } from "./inbox-row";
import type { AppLink, NoteKind } from "./links";
import type { Message } from "./messages";

/** No editor makes anything this deep. Without an end, a made-up body could use up the stack. */
const DEEPEST = 40;

type Node = {
    type?: unknown;
    text?: unknown;
    href?: unknown;
    content?: unknown;
    children?: unknown;
    props?: unknown;
};

const isNode = (value: unknown): value is Node => !!value && typeof value === "object";
const text = (value: unknown): string => (typeof value === "string" ? value : "");

const props = (node: Node): Record<string, string> => {
    const from = isNode(node.props) ? (node.props as Record<string, unknown>) : {};
    return Object.fromEntries(
        Object.entries(from).filter((entry): entry is [string, string] => {
            return typeof entry[1] === "string";
        })
    );
};

export type MediaKind = "image" | "gif" | "video" | "audio" | "file" | "table" | "diagram";

const MEDIA: Record<string, MediaKind> = {
    image: "image",
    video: "video",
    audio: "audio",
    file: "file",
    table: "table",
    diagram: "diagram",
};

/**
 * The body, followed by the files that are attached to the message instead of being part of it.
 */
export function bodyOf(message: Message): unknown[] {
    const body = Array.isArray(message.body) ? (message.body as unknown[]) : [];
    if (!Array.isArray(message.attachments)) return body;
    const files = message.attachments.filter(isNode).map((file) => {
        const { fileUrl, fileName, mime } = file as Record<string, unknown>;
        const kind = text(mime).split("/")[0]!;
        return {
            type: ["image", "video", "audio"].includes(kind) ? kind : "file",
            props: { url: text(fileUrl), name: text(fileName) },
        };
    });
    return files.length ? [...body, ...files] : body;
}

/** What a reference is called when its own title is missing. */
export interface RefWords {
    note: string;
    chat: string;
    project: string;
}

/** The text of one inline part as a person reads it. Unknown parts give their text, if any. */
export function inlineText(part: unknown, words: RefWords, depth = 0): string {
    if (typeof part === "string") return part;
    if (!isNode(part)) return "";
    const p = props(part);
    switch (part.type) {
        case "link":
            return contentText(part.content, words, depth + 1) || text(part.href);
        case "mention":
            return p.userName ? `@${p.userName}` : "";
        case "mentionGroup":
            return p.groupName ? `@${p.groupName}` : "";
        case "customEmoji":
            return p.name ? `:${p.name}:` : "";
        case "hashTask":
            return taskLabel(p);
        case "hashNote":
            return `#${p.title || words.note}`;
        case "hashChat":
            return `#${p.chatName || words.chat}`;
        case "hashProject":
            return `#${p.projectName || words.project}`;
        default:
            return text(part.text) || contentText(part.content, words, depth + 1);
    }
}

export function contentText(content: unknown, words: RefWords, depth = 0): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content) || depth > DEEPEST) return "";
    return content.map((part) => inlineText(part, words, depth)).join("");
}

/** The same label as on the web: "#PRJ-12 · Title", or "#PRJ-12" for a compact one. */
function taskLabel(p: Record<string, string>): string {
    const id = p.displayId || p.taskId || "";
    const title = p.labelMode === "id" ? "" : p.title;
    const label = [id, title].filter(Boolean).join(" · ");
    return label && `#${label}`;
}

export interface Preview {
    /** What the message opens with, when that is not text. */
    media: MediaKind | null;
    /** How many pictures there are. */
    images: number;
    /** The first lines that have something on them. */
    lines: string[];
    /** More has words than the lines hold. */
    more?: boolean;
}

const LISTED = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);

/** `listed`: a row of a list keeps a mark before it, so that it reads as one. */
export function previewOf(
    body: unknown,
    words: RefWords,
    max = 2,
    { listed = false } = {}
): Preview {
    const preview: Preview = { media: null, images: 0, lines: [] };
    const walk = (blocks: unknown, depth = 0) => {
        if (!Array.isArray(blocks) || depth > DEEPEST) return;
        for (const block of blocks) {
            if (!isNode(block)) continue;
            const media = Object.hasOwn(MEDIA, String(block.type))
                ? MEDIA[String(block.type)]
                : undefined;
            if (media) {
                if (media === "image") preview.images += 1;
                if (!preview.lines.length) preview.media ??= mediaKind(media, props(block).url);
            } else {
                const lines = contentText(block.content, words)
                    .split("\n")
                    .map((line) => line.trim())
                    .filter(Boolean);
                if (listed && lines[0] && LISTED.has(String(block.type))) {
                    lines[0] = `• ${lines[0]}`;
                }
                const room = max - preview.lines.length;
                if (lines.length > room) preview.more = true;
                preview.lines.push(...lines.slice(0, room));
            }
            walk(block.children, depth + 1);
        }
    };
    walk(body);
    return preview;
}

/** A GIF is stored as a picture whose address ends in .gif. */
function mediaKind(kind: MediaKind, url = ""): MediaKind {
    return kind === "image" && /\.gif$/i.test(url.split(/[?#]/)[0] ?? "") ? "gif" : kind;
}

export interface TextStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    code?: boolean;
    /** The web editor's name of a color, such as "red". */
    textColor?: string;
    backgroundColor?: string;
}

/** One run of text in a line. */
export interface Inline extends TextStyle {
    text: string;
    /** An address as it came. `openable` decides whether it may be opened. */
    href?: string;
    /** Something in Genos. */
    link?: AppLink;
    /** The same for what may have no screen here, such as a source of an answer. */
    target?: Target;
    /** The person or the group it names. */
    mention?: { userId?: string };
    /** A team's emoji. `text` is its `:name:`, for where only text can be shown. */
    picture?: { name: string; url: string };
}

export type TextRole = "paragraph" | "heading" | "quote" | "bullet" | "number" | "check" | "alert";

export type Block = { key: string; depth: number } & (
    | {
          kind: "text";
          role: TextRole;
          /** 1 to 6, for a heading. */
          level?: number;
          /** For a numbered item. */
          number?: number;
          checked?: boolean;
          /** warning, error, info or success, for an alert. */
          tone?: string;
          content: Inline[];
      }
    /** Text that must keep its lines and spaces: code, a formula, a diagram's source. */
    | { kind: "code"; code: string }
    | { kind: "table"; rows: Inline[][][]; header: boolean }
    | { kind: "media"; media: MediaKind; url: string; name: string; caption: string }
    | { kind: "divider" }
);

const ROLES: Record<string, TextRole> = {
    paragraph: "paragraph",
    heading: "heading",
    quote: "quote",
    bulletListItem: "bullet",
    toggleListItem: "bullet",
    numberedListItem: "number",
    checkListItem: "check",
    alert: "alert",
};

const own = <T>(map: Record<string, T>, key: unknown): T | undefined =>
    typeof key === "string" && Object.hasOwn(map, key) ? map[key] : undefined;

/** An id from a body. It becomes part of a route, so anything else is left out. */
const linkId = (value: unknown): string | null => {
    const id = typeof value === "number" ? String(value) : value;
    return typeof id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : null;
};

/** The web names where a personal note was found; it is the same note. */
const NOTE_KINDS: Record<string, NoteKind> = {
    my: "personal",
    shared: "personal",
    team: "personal",
    personal: "personal",
    task: "task",
    chat: "chat",
};

/** What a reference in a message opens. */
function reference(type: unknown, props: Record<string, unknown>): AppLink | undefined {
    if (type === "hashTask") {
        const id = linkId(props.taskId);
        return id ? { screen: "task", id } : undefined;
    }
    if (type === "hashNote") {
        const id = linkId(props.noteId);
        const kind = own(NOTE_KINDS, props.noteKind);
        return id && kind ? { screen: "note", id, kind } : undefined;
    }
    if (type === "hashChat") {
        const id = linkId(props.chatId);
        return id ? { screen: "chat", id } : undefined;
    }
    if (type === "hashProject") {
        const id = linkId(props.projectId);
        return id ? { screen: "project", id } : undefined;
    }
    // "AI app" is no person: there is no page to open.
    if (type === "mention" && props.userId !== AI_APP_ID) {
        const id = linkId(props.userId);
        return id ? { screen: "person", id, name: text(props.userName) } : undefined;
    }
    if (type === "mentionGroup") {
        const id = linkId(props.groupId);
        // "0" is what the editor writes when it does not know the group.
        return id && id !== "0" ? { screen: "group", id, name: text(props.groupName) } : undefined;
    }
    return undefined;
}

const STYLES = ["bold", "italic", "underline", "strike", "code"] as const;
const COLORS = ["textColor", "backgroundColor"] as const;

function inlines(content: unknown, words: RefWords, href?: string, depth = 0): Inline[] {
    if (typeof content === "string") {
        return content ? [{ text: content, ...(href && { href }) }] : [];
    }
    if (!Array.isArray(content) || depth > DEEPEST) return [];
    return content.flatMap((part): Inline[] => {
        if (isNode(part) && part.type === "link") {
            const target = text(part.href);
            const inside = inlines(part.content, words, target, depth + 1);
            return inside.length ? inside : target ? [{ text: target, href: target }] : [];
        }
        const shown = inlineText(part, words);
        if (!shown) return [];
        const run: Inline = { text: shown };
        if (href) run.href = href;
        if (!isNode(part)) return [run];
        const styles = isNode((part as { styles?: unknown }).styles)
            ? ((part as { styles: unknown }).styles as Record<string, unknown>)
            : {};
        for (const style of STYLES) if (styles[style] === true) run[style] = true;
        for (const color of COLORS) {
            const name = styles[color];
            if (typeof name === "string" && name && name !== "default") run[color] = name;
        }
        if (part.type === "math") run.code = true;
        const values = (isNode(part.props) ? part.props : {}) as Record<string, unknown>;
        if (part.type === "mention" || part.type === "mentionGroup") {
            run.mention = { userId: text(values.userId) || undefined };
        }
        if (part.type === "customEmoji" && typeof values.url === "string" && values.url) {
            run.picture = { name: text(values.name), url: values.url };
        }
        const link = reference(part.type, values);
        if (link) run.link = link;
        return [run];
    });
}

/** `{ type: "tableContent", rows: [{ cells: [...] }] }`; a cell is inline content or wraps it. */
function table(content: unknown, words: RefWords): { rows: Inline[][][]; header: boolean } {
    const from = (isNode(content) ? content : {}) as { rows?: unknown; headerRows?: unknown };
    const rows = (Array.isArray(from.rows) ? from.rows : []).map((row: unknown) => {
        const cells = isNode(row) ? (row as { cells?: unknown }).cells : null;
        return (Array.isArray(cells) ? cells : []).map((cell: unknown) =>
            inlines(isNode(cell) && !Array.isArray(cell) ? cell.content : cell, words)
        );
    });
    return { rows, header: Number(from.headerRows) > 0 };
}

const fileName = (url: string): string => {
    const last = url.split(/[?#]/)[0]?.split("/").pop() ?? "";
    try {
        return decodeURIComponent(last);
    } catch {
        return last;
    }
};

/**
 * The whole message, ready to draw: nested blocks become one list with a depth. An unknown kind of
 * block shows whatever text it has, so nothing a person wrote is silently missing.
 */
export function readBody(body: unknown, words: RefWords): Block[] {
    const blocks: Block[] = [];
    const walk = (nodes: unknown, depth: number, path: string) => {
        if (depth > DEEPEST) return;
        let number = 0;
        (Array.isArray(nodes) ? nodes : []).forEach((node: unknown, index: number) => {
            if (!isNode(node)) return;
            const at = { key: `${path}${index}`, depth };
            const values = (isNode(node.props) ? node.props : {}) as Record<string, unknown>;
            if (node.type === "numberedListItem") {
                number = number ? number + 1 : Number(values.start) || 1;
            } else {
                number = 0;
            }
            const media = own(MEDIA, node.type);
            if (node.type === "table") {
                blocks.push({ ...at, kind: "table", ...table(node.content, words) });
            } else if (node.type === "divider") {
                blocks.push({ ...at, kind: "divider" });
            } else if (["codeBlock", "mathBlock", "diagram"].includes(String(node.type))) {
                blocks.push({ ...at, kind: "code", code: contentText(node.content, words) });
            } else if (media) {
                const url = text(values.url);
                blocks.push({
                    ...at,
                    kind: "media",
                    media: mediaKind(media, url),
                    url,
                    name: text(values.name) || fileName(url),
                    caption: text(values.caption),
                });
            } else {
                const role = own(ROLES, node.type) ?? "paragraph";
                blocks.push({
                    ...at,
                    kind: "text",
                    role,
                    ...(role === "heading" && { level: Number(values.level) || 1 }),
                    ...(role === "number" && { number }),
                    ...(role === "check" && { checked: values.checked === true }),
                    ...(role === "alert" && { tone: text(values.type) }),
                    content: inlines(node.content, words),
                });
            }
            walk(node.children, depth + 1, `${path}${index}.`);
        });
    };
    walk(body, 0, "");
    // The web editor keeps an empty line at the end.
    while (blocks.length) {
        const last = blocks[blocks.length - 1]!;
        const blank =
            last.kind === "text" &&
            last.role === "paragraph" &&
            !last.content.some((i) => i.text.trim());
        if (!blank) break;
        blocks.pop();
    }
    return blocks;
}

/** The message as plain text, for copying and for a screen reader. */
export function plainText(blocks: Block[], words: Record<MediaKind, string>): string {
    const line = (content: Inline[]) => content.map((run) => run.text).join("");
    return blocks
        .map((block) => {
            switch (block.kind) {
                case "text": {
                    const sign =
                        block.role === "number"
                            ? `${block.number}. `
                            : block.role === "bullet"
                              ? "• "
                              : block.role === "check"
                                ? block.checked
                                    ? "☑ "
                                    : "☐ "
                                : "";
                    return "  ".repeat(block.depth) + sign + line(block.content);
                }
                case "code":
                    return block.code;
                case "table":
                    return block.rows.map((row) => row.map(line).join("\t")).join("\n");
                case "media":
                    return [words[block.media], block.name, block.caption]
                        .filter(Boolean)
                        .join(" ");
                case "divider":
                    return "";
            }
        })
        .join("\n");
}
