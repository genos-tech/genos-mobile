/**
 * The message field with formatting speaks HTML: a small fixed set of tags. This turns it into
 * the web editor's blocks and back. Colors travel by their names; the field gives them their
 * values.
 */
import { inlineText, type RefWords } from "./body";

/** In front of a kept text that has formatting. Nobody can type this character. */
export const RICH = "\u0001";

export type Styles = {
    bold?: true;
    italic?: true;
    underline?: true;
    strike?: true;
    code?: true;
    textColor?: string;
    backgroundColor?: string;
};
export type TextPart = { type: "text"; text: string; styles: Styles };
export type LinkPart = { type: "link"; href: string; content: TextPart[] };
/** Something that stands in the text as one thing: a person, a task, a team's emoji. */
export type NodePart = {
    type:
        | "mention"
        | "mentionGroup"
        | "customEmoji"
        | "hashTask"
        | "hashNote"
        | "hashChat"
        | "hashProject";
    props: Record<string, string>;
};
export type Part = TextPart | LinkPart | NodePart;

export interface RichBlock {
    type: string;
    props: Record<string, unknown>;
    content: Part[];
    children: never[];
}

const FLAGS = ["bold", "italic", "underline", "strike", "code"] as const;
const TAG: Record<(typeof FLAGS)[number], string> = {
    bold: "b",
    italic: "i",
    underline: "u",
    strike: "s",
    code: "code",
};
const SIGN: Record<NodePart["type"], string> = {
    mention: "@",
    mentionGroup: "@",
    customEmoji: ":",
    hashTask: "#",
    hashNote: "#",
    hashChat: "#",
    hashProject: "#",
};

const isNodeType = (type: unknown): type is NodePart["type"] =>
    typeof type === "string" && Object.hasOwn(SIGN, type);

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
};

export const decode = (text: string): string =>
    text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
        if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
        const hex = name[1] === "x" || name[1] === "X";
        const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });

const escape = (text: string): string =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\u00a0/g, "&nbsp;");
const attribute = (text: string): string => escape(text).replace(/"/g, "&quot;");

const TOKEN =
    /<(\/?)([a-z0-9]+)((?:\s+[^\s"'=<>/]+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*\/?>|([^<]+|<)/gi;
const ATTRIBUTE = /([^\s"'=<>/]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g;

const attributesOf = (source: string): Record<string, string> =>
    Object.fromEntries(
        [...source.matchAll(ATTRIBUTE)].map((one) => [one[1]!, decode(one[2] ?? one[3] ?? "")])
    );

function colorsOf(style = ""): Styles {
    const found: Styles = {};
    for (const declaration of style.split(";")) {
        const [property, value] = declaration.split(":").map((side) => side.trim());
        if (!value) continue;
        if (property === "color") found.textColor = value;
        if (property === "background-color") found.backgroundColor = value;
    }
    return found;
}

const sameStyles = (a: Styles, b: Styles) =>
    FLAGS.every((flag) => !a[flag] === !b[flag]) &&
    a.textColor === b.textColor &&
    a.backgroundColor === b.backgroundColor;

/** Text of the same look in a row is one part, as the web keeps it. */
function joined(parts: Part[]): Part[] {
    const out: Part[] = [];
    for (const part of parts) {
        const last = out[out.length - 1];
        if (part.type === "text") {
            if (!part.text) continue;
            if (last?.type === "text" && sameStyles(last.styles, part.styles)) {
                out[out.length - 1] = { ...last, text: last.text + part.text };
                continue;
            }
        }
        out.push(part);
    }
    return out;
}

/** What to do with text that is neither code nor a link: find the people and addresses in it. */
export type Split = (text: string) => Part[];

function styled(found: Part[], styles: Styles): Part[] {
    return found.map((part): Part => {
        if (part.type === "text") return { ...part, styles };
        if (part.type !== "link") return part;
        return { ...part, content: part.content.map((inside) => ({ ...inside, styles })) };
    });
}

export function htmlToBlocks(html: string, split?: Split): RichBlock[] {
    const blocks: RichBlock[] = [];
    let container: "bullet" | "number" | "check" | "quote" | "code" | null = null;
    /** The lines of a quote or of code: they are one block. */
    let lines: Part[][] = [];
    let line: { tag: string; checked: boolean; parts: Part[] } | null = null;
    let link: { href: string; content: TextPart[] } | null = null;
    let mention: { attributes: Record<string, string>; text: string } | null = null;
    const open: { tag: string; styles: Styles }[] = [];

    const push = (type: string, content: Part[], props: Record<string, unknown> = {}) =>
        blocks.push({ type, props, content: joined(content), children: [] });
    const finishLine = () => {
        if (!line) return;
        const { tag, checked, parts } = line;
        line = null;
        if (container === "quote" || container === "code") lines.push(parts);
        else if (container === "bullet") push("bulletListItem", parts);
        else if (container === "number") push("numberedListItem", parts);
        else if (container === "check") push("checkListItem", parts, checked ? { checked } : {});
        else if (/^h[1-6]$/.test(tag)) push("heading", parts, { level: Number(tag[1]) });
        else push("paragraph", parts);
    };
    const finishContainer = () => {
        if (container === "quote" || container === "code") {
            const content = lines.flatMap((parts, index): Part[] =>
                index ? [{ type: "text", text: "\n", styles: {} }, ...parts] : parts
            );
            push(container === "quote" ? "quote" : "codeBlock", content);
        }
        container = null;
        lines = [];
    };
    const add = (text: string) => {
        if (!line) return;
        const styles: Styles = Object.assign({}, ...open.map((one) => one.styles));
        if (container === "code") {
            line.parts.push({ type: "text", text, styles: {} });
        } else if (link) {
            link.content.push({ type: "text", text, styles });
        } else if (split && !styles.code) {
            line.parts.push(...styled(split(text), styles));
        } else {
            line.parts.push({ type: "text", text, styles });
        }
    };

    for (const [, closing, name, source, text] of html.matchAll(TOKEN)) {
        if (text !== undefined) {
            if (mention) mention.text += decode(text);
            else add(decode(text));
            continue;
        }
        const tag = name!.toLowerCase();
        if (mention) {
            if (!closing || tag !== "mention") continue;
            const { kind, text: _text, indicator: _indicator, ...props } = mention.attributes;
            const inside = mention.text;
            mention = null;
            if (isNodeType(kind) && line) line.parts.push({ type: kind, props });
            else add(inside);
            continue;
        }
        if (tag === "br") {
            if (line) continue;
            if (container === "quote" || container === "code") lines.push([]);
            else push("paragraph", []);
        } else if (tag === "ul" || tag === "ol" || tag === "blockquote" || tag === "codeblock") {
            finishLine();
            finishContainer();
            if (closing) continue;
            if (tag === "ol") container = "number";
            else if (tag === "blockquote") container = "quote";
            else if (tag === "codeblock") container = "code";
            else
                container = attributesOf(source!)["data-type"] === "checkbox" ? "check" : "bullet";
        } else if (tag === "li" || tag === "p" || /^h[1-6]$/.test(tag)) {
            if (closing) {
                // A paragraph inside a list item is that item.
                if (line?.tag === tag) finishLine();
            } else if (!line) {
                line = { tag, checked: "checked" in attributesOf(source!), parts: [] };
            }
        } else if (tag === "mention") {
            if (!closing) mention = { attributes: attributesOf(source!), text: "" };
        } else if (tag === "a") {
            if (!closing) {
                link = { href: attributesOf(source!).href ?? "", content: [] };
            } else if (link) {
                const content = joined(link.content) as TextPart[];
                if (line && content.length) {
                    line.parts.push({ type: "link", href: link.href, content });
                }
                link = null;
            }
        } else if (closing) {
            const at = open.map((one) => one.tag).lastIndexOf(tag);
            if (at >= 0) open.splice(at, 1);
        } else {
            const flag = FLAGS.find((one) => TAG[one] === tag);
            if (flag) open.push({ tag, styles: { [flag]: true } });
            else if (tag === "span") {
                open.push({ tag, styles: colorsOf(attributesOf(source!).style) });
            }
        }
    }
    finishLine();
    finishContainer();
    return blocks;
}

function textHtml({ text, styles }: TextPart): string {
    let html = escape(text);
    const colors = [
        styles.textColor && `color: ${styles.textColor};`,
        styles.backgroundColor && `background-color: ${styles.backgroundColor};`,
    ]
        .filter(Boolean)
        .join(" ");
    if (colors) html = `<span style="${attribute(colors)}">${html}</span>`;
    for (const flag of [...FLAGS].reverse()) {
        if (styles[flag]) html = `<${TAG[flag]}>${html}</${TAG[flag]}>`;
    }
    return html;
}

/** A name that stands in the text, as the field keeps it. */
export function mentionHtml(part: NodePart, words: RefWords): string {
    const shown = inlineText(part, words);
    const values = Object.entries(part.props)
        .map(([name, value]) => ` ${name}="${attribute(String(value))}"`)
        .join("");
    return (
        `<mention text="${attribute(shown)}" indicator="${SIGN[part.type]}"` +
        ` kind="${part.type}"${values}>${escape(shown)}</mention>`
    );
}

/** The parts of a block of the web editor, as far as the field can hold them. */
function partsOf(content: unknown): Part[] | null {
    if (content === undefined) return [];
    if (typeof content === "string") return [{ type: "text", text: content, styles: {} }];
    if (!Array.isArray(content)) return null;
    const parts: Part[] = [];
    for (const raw of content as unknown[]) {
        if (typeof raw === "string") {
            parts.push({ type: "text", text: raw, styles: {} });
            continue;
        }
        const part = (raw ?? {}) as Record<string, unknown>;
        if (part.type === "text" && typeof part.text === "string") {
            parts.push({ type: "text", text: part.text, styles: (part.styles ?? {}) as Styles });
        } else if (part.type === "link" && typeof part.href === "string") {
            const inside = partsOf(part.content);
            if (!inside?.every((one) => one.type === "text")) return null;
            parts.push({ type: "link", href: part.href, content: inside });
        } else if (isNodeType(part.type)) {
            parts.push({ type: part.type, props: (part.props ?? {}) as Record<string, string> });
        } else {
            return null;
        }
    }
    return parts;
}

/** The parts of one block, cut at its line breaks. */
function linesOf(parts: Part[]): Part[][] {
    const lines: Part[][] = [[]];
    for (const part of parts) {
        if (part.type !== "text") {
            lines[lines.length - 1]!.push(part);
            continue;
        }
        part.text.split("\n").forEach((text, index) => {
            if (index) lines.push([]);
            if (text) lines[lines.length - 1]!.push({ ...part, text });
        });
    }
    return lines;
}

const LIST: Record<string, [open: string, close: string]> = {
    bulletListItem: ["<ul>", "</ul>"],
    numberedListItem: ["<ol>", "</ol>"],
    checkListItem: ['<ul data-type="checkbox">', "</ul>"],
};

/** Null when the body has a kind of thing the field has no tag for. */
export function blocksToHtml(body: unknown[], words: RefWords): string | null {
    const out: string[] = ["<html>"];
    let list = "";
    const closeList = () => {
        if (list) out.push(LIST[list]![1]);
        list = "";
    };
    for (const raw of body) {
        const block = (raw ?? {}) as Record<string, unknown>;
        const type = typeof block.type === "string" ? block.type : "paragraph";
        const props = (block.props ?? {}) as Record<string, unknown>;
        const parts = partsOf(block.content);
        if (!parts || (block.children as unknown[] | undefined)?.length) return null;
        const inner = (line: Part[]) =>
            line
                .map((part) => {
                    if (part.type === "text") return textHtml(part);
                    if (part.type !== "link") return mentionHtml(part, words);
                    return `<a href="${attribute(part.href)}">${part.content.map(textHtml).join("")}</a>`;
                })
                .join("");
        const wrapped = (tag: string, line: Part[]) =>
            line.length ? `<${tag}>${inner(line)}</${tag}>` : "<br>";
        if (LIST[type]) {
            if (list !== type) {
                closeList();
                out.push(LIST[type]![0]);
                list = type;
            }
            const tag = props.checked === true ? "li checked" : "li";
            out.push(`<${tag}>${inner(parts)}</li>`);
            continue;
        }
        closeList();
        if (type === "paragraph") {
            out.push(...linesOf(parts).map((line) => wrapped("p", line)));
        } else if (type === "heading") {
            const level = Math.min(6, Math.max(1, Number(props.level) || 1));
            out.push(`<h${level}>${inner(parts)}</h${level}>`);
        } else if (type === "quote" || type === "codeBlock") {
            const tag = type === "quote" ? "blockquote" : "codeblock";
            out.push(`<${tag}>`, ...linesOf(parts).map((line) => wrapped("p", line)), `</${tag}>`);
        } else {
            return null;
        }
    }
    closeList();
    out.push("</html>");
    return out.join("\n");
}

const UNSET: unknown[] = [undefined, null, "", false, "default"];

const kept = (props: unknown): [string, string][] =>
    Object.entries((props ?? {}) as Record<string, unknown>)
        .filter(
            ([name, value]) =>
                !UNSET.includes(value) &&
                !(name === "textAlignment" && value === "left") &&
                !(name === "language" && value === "text")
        )
        .map(([name, value]): [string, string] => [name, String(value)])
        .sort(([a], [b]) => a.localeCompare(b));

const compared = (parts: Part[]): unknown[] =>
    joined(parts).map((part) => {
        if (part.type === "text") return [part.text, kept(part.styles)];
        if (part.type === "link") return [part.href, compared(part.content)];
        return [part.type, kept(part.props)];
    });

/**
 * Two bodies that say and look the same. A line break in a paragraph is a new paragraph, and empty
 * lines at the end do not count.
 */
export function sameBody(one: unknown[], other: unknown[]): boolean {
    const read = (body: unknown[]) => {
        const blocks = body.flatMap((raw) => {
            const block = (raw ?? {}) as Record<string, unknown>;
            const type = block.type ?? "paragraph";
            const parts = partsOf(block.content);
            const rest = [
                kept(block.props),
                (block.children as unknown[] | undefined)?.length ?? 0,
            ];
            if (!parts) return [[type, rest, JSON.stringify(block.content)]];
            if (type !== "paragraph") return [[type, rest, compared(parts)]];
            return linesOf(parts).map((line) => [type, rest, compared(line)]);
        });
        const empty = JSON.stringify(["paragraph", [[], 0], []]);
        while (blocks.length && JSON.stringify(blocks[blocks.length - 1]) === empty) blocks.pop();
        return JSON.stringify(blocks);
    };
    return read(one) === read(other);
}

/** The words of a kept text, one line each. */
export function draftPlain(draft: string): string {
    if (!draft.startsWith(RICH)) return draft;
    let text = "";
    let afterTag = false;
    for (const [, closing, tag = "", , words] of draft.slice(RICH.length).matchAll(TOKEN)) {
        // The new line that follows a tag only lays out the HTML.
        if (words !== undefined) text += afterTag ? words.replace(/^\n/, "") : words;
        else if (tag === "br" || (closing && /^(p|li|h[1-6])$/.test(tag))) text += "\n";
        afterTag = words === undefined;
    }
    return decode(text).replace(/\n$/, "");
}

/**
 * What to keep of the field: plain words when that is all it is, so a chat's row and an older
 * reader of drafts see them as they are.
 */
export function draftOf(html: string): string {
    const blocks = htmlToBlocks(html);
    const plain = blocks.every(
        (block) =>
            block.type === "paragraph" &&
            block.content.every((part) => part.type === "text" && !Object.keys(part.styles).length)
    );
    if (!plain) return RICH + html;
    return blocks
        .map((block) => block.content.map((part) => (part as TextPart).text).join(""))
        .join("\n");
}

const MENTION = /<mention\b([^>]*)>[^<]*<\/mention>/g;
const IMAGE = /<img\b([^>]*?)\s*\/?>/g;

/**
 * The field draws a team's emoji as a picture, where the phone holds one (`pictureOf`). `stands`
 * remembers what each picture is, so that the same words come back out (`withEmojiNames`).
 */
export function withEmojiPictures(
    html: string,
    pictureOf: (url: string) => string | null,
    side: number,
    stands: Map<string, string>
): string {
    return html.replace(MENTION, (whole, source: string) => {
        const { kind, url } = attributesOf(source);
        const picture = kind === "customEmoji" && url ? pictureOf(url) : null;
        if (!picture) return whole;
        stands.set(picture, whole);
        return `<img src="${attribute(picture)}" width="${side}" height="${side}" />`;
    });
}

/** And back: what the field holds, with each picture as what it stands for. */
export function withEmojiNames(html: string, stands: ReadonlyMap<string, string>): string {
    return html.replace(
        IMAGE,
        (whole, source: string) => stands.get(attributesOf(source).src ?? "") ?? whole
    );
}

/** The field knows colors by their values, a body by their names. */
export type Named = Record<string, string>;

const COLOR = /(background-color|color): ([^;"]+);/g;

/** The field's HTML with each color under its name. A color with no name is left out. */
export function withColorNames(html: string, words: Named[], grounds: Named[]): string {
    const nameOf = (palettes: Named[], value: string) =>
        palettes
            .flatMap((palette) => Object.entries(palette))
            .find(([, hex]) => hex.toLowerCase() === value.toLowerCase())?.[0];
    return html.replace(COLOR, (_, property: string, value: string) => {
        const name = nameOf(property === "color" ? words : grounds, value);
        return name ? `${property}: ${name};` : "";
    });
}

/** And back: the values the field is to draw. */
export function withColorValues(html: string, words: Named, grounds: Named): string {
    return html.replace(COLOR, (_, property: string, name: string) => {
        const value = (property === "color" ? words : grounds)[name];
        return value ? `${property}: ${value};` : "";
    });
}
