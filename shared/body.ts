/**
 * Reads a message body: the web editor's block format. It comes from other people and from older
 * versions, so anything can be missing or unknown, and nothing here throws.
 */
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

/** What a reference is called when its own title is missing. */
export interface RefWords {
    note: string;
    chat: string;
    project: string;
}

/** The text of one inline part as a person reads it. Unknown parts give their text, if any. */
export function inlineText(part: unknown, words: RefWords): string {
    if (typeof part === "string") return part;
    if (!isNode(part)) return "";
    const p = props(part);
    switch (part.type) {
        case "link":
            return contentText(part.content, words) || text(part.href);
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
            return text(part.text) || contentText(part.content, words);
    }
}

export function contentText(content: unknown, words: RefWords): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content.map((part) => inlineText(part, words)).join("");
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
}

export function previewOf(body: unknown, words: RefWords, max = 2): Preview {
    const preview: Preview = { media: null, images: 0, lines: [] };
    const walk = (blocks: unknown) => {
        if (!Array.isArray(blocks)) return;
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
                preview.lines.push(...lines.slice(0, max - preview.lines.length));
            }
            walk(block.children);
        }
    };
    walk(body);
    return preview;
}

/** A GIF is stored as a picture whose address ends in .gif. */
function mediaKind(kind: MediaKind, url = ""): MediaKind {
    return kind === "image" && /\.gif$/i.test(url.split(/[?#]/)[0] ?? "") ? "gif" : kind;
}
