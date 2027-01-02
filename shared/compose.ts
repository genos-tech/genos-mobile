/** Turns typed text into the web editor's block format, and back. */
import { savedName } from "./ai-asks";
import { readBody, type RefWords } from "./body";
import { shortcode } from "./emoji";
import { type Person, splitMentions } from "./mentions";
import {
    blocksToHtml,
    draftPlain,
    htmlToBlocks,
    type Part,
    RICH,
    sameBody,
    type TextPart,
} from "./rich";

/** Japanese and Chinese go on without a space, and are not part of an address as it is copied. */
const ADDRESS = /https?:\/\/[^\s<>"'`\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+/gi;
/** What follows an address in a sentence and is not part of it. */
const AFTER = /[.,;:!?。、，．！？」』）\]}]+$/;

/** A team's emoji that can stand in a text: the web keeps its picture's address in the body. */
export interface NamedPicture {
    name: string;
    url: string;
}

const plain = (text: string): TextPart => ({ type: "text", text, styles: {} });

/** `:name:` of a known picture becomes that picture. Any other stays as it was typed. */
function pictured(text: string, emoji: NamedPicture[]): Part[] {
    const found: Part[] = [];
    let from = 0;
    for (let at = text.indexOf(":"); at >= 0; at = text.indexOf(":", at + 1)) {
        if (at < from) continue;
        const one = emoji.find(({ name }) => text.startsWith(shortcode(name), at));
        if (!one) continue;
        if (at > from) found.push(plain(text.slice(from, at)));
        found.push({ type: "customEmoji", props: { name: one.name, url: one.url } });
        from = at + shortcode(one.name).length;
    }
    if (from < text.length) found.push(plain(text.slice(from)));
    return found;
}

const named = (text: string, people: Person[], emoji: NamedPicture[]): Part[] =>
    splitMentions(text, people).flatMap((part): Part[] =>
        typeof part === "string"
            ? pictured(part, emoji)
            : [{ type: "mention", props: { userId: part.userId, userName: savedName(part) } }]
    );

/** Addresses first: "https://example.com/@Ben" names nobody. */
function parts(line: string, people: Person[], emoji: NamedPicture[]): Part[] {
    const found: Part[] = [];
    let from = 0;
    for (const match of line.matchAll(ADDRESS)) {
        let address = match[0].replace(AFTER, "");
        // "(https://example.com/a)" but also "https://example.com/a_(b)".
        const count = (sign: string) => address.split(sign).length;
        while (address.endsWith(")") && count(")") > count("(")) {
            address = address.slice(0, -1).replace(AFTER, "");
        }
        if (/^https?:\/\/$/i.test(address)) continue;
        if (match.index > from) {
            found.push(...named(line.slice(from, match.index), people, emoji));
        }
        found.push({ type: "link", href: address, content: [plain(address)] });
        from = match.index + address.length;
    }
    if (from < line.length) found.push(...named(line.slice(from), people, emoji));
    return found;
}

/**
 * Null when there is nothing to send. `typed` is plain text, where every line is a paragraph as
 * in the web editor, or what the field with formatting kept.
 */
export function compose(
    typed: string,
    people: Person[] = [],
    emoji: NamedPicture[] = []
): { body: unknown[]; bodyText: string } | null {
    if (typed.startsWith(RICH)) return formatted(typed, people, emoji);
    const text = typed
        .replace(/\r\n?/g, "\n")
        .replace(/^(\s*\n)+/, "")
        .trimEnd();
    if (!text) return null;
    const lines = text.split("\n");
    return {
        body: lines.map((line) => ({
            type: "paragraph",
            props: {},
            content: parts(line, people, emoji),
            children: [],
        })),
        // Shown where there is room for one line only.
        bodyText: lines[0]!.trim(),
    };
}

function formatted(typed: string, people: Person[], emoji: NamedPicture[]) {
    const blocks = htmlToBlocks(typed.slice(RICH.length), (text) => parts(text, people, emoji));
    const says = (block: (typeof blocks)[number]) =>
        block.content.some((part) => part.type !== "text" || part.text.trim() !== "");
    const from = blocks.findIndex(says);
    if (from < 0) return null;
    let to = blocks.length;
    while (!says(blocks[to - 1]!)) to -= 1;
    const first = draftPlain(typed)
        .split("\n")
        .map((line) => line.trim())
        .find(Boolean);
    return { body: blocks.slice(from, to) as unknown[], bodyText: first ?? "" };
}

/** A kept text as the field with formatting takes it. */
export function draftHtml(
    draft: string,
    people: Person[],
    emoji: NamedPicture[],
    words: RefWords
): string {
    if (draft.startsWith(RICH)) return draft.slice(RICH.length);
    const made = compose(draft, people, emoji);
    return made ? (blocksToHtml(made.body, words) ?? "") : "";
}

/** One kept text after another: what could not be sent, and what was written since. */
export function joinDrafts(first: string, second: string, words: RefWords): string {
    if (!first || !second) return first || second;
    if (!first.startsWith(RICH) && !second.startsWith(RICH)) return `${first}\n${second}`;
    const inner = (draft: string) =>
        draftHtml(draft, [], [], words).replace(/^<html>\n?|\n?<\/html>$/g, "");
    return `${RICH}<html>\n${inner(first)}\n${inner(second)}\n</html>`;
}

type Raw = Record<string, unknown>;

/** What the web editor writes when nothing was chosen. */
const unset = (values: unknown): boolean =>
    Object.values((values ?? {}) as Raw).every(
        (value) => !value || value === "default" || value === "left"
    );

const isPlainPart = (part: unknown): boolean => {
    const { type, styles, content, props } = (part ?? {}) as Raw;
    if (type === "text") return unset(styles);
    if (type === "link") {
        return (
            typeof content === "string" || (Array.isArray(content) && content.every(isPlainPart))
        );
    }
    const values = props as Raw | undefined;
    if (type === "customEmoji") return !!values?.name && !!values.url;
    return type === "mention" && !!values?.userId;
};

/** Looks at the block itself: what is read for the screen no longer tells everything apart. */
const isPlainBlock = (block: unknown): boolean => {
    const { type, props, content, children } = (block ?? {}) as Raw;
    return (
        type === "paragraph" &&
        unset(props) &&
        !(children as unknown[] | undefined)?.length &&
        (content === undefined ||
            typeof content === "string" ||
            (Array.isArray(content) && content.every(isPlainPart)))
    );
};

/**
 * The text of a message for the message field, with the people and the team emoji it names: plain
 * words where that is all it is, else with its formatting. Null when the field could not give the
 * same message back, such as one with a table or a list within a list: editing it here would lose
 * them.
 */
export function editable(
    body: unknown,
    words: RefWords
): { text: string; people: Person[]; emoji: NamedPicture[] } | null {
    if (!Array.isArray(body) || !body.length) return null;
    const plainly = plainOf(body, words);
    if (plainly) return plainly;
    const html = blocksToHtml(body, words);
    if (html === null || !sameBody(htmlToBlocks(html), body)) return null;
    return { text: RICH + html, people: [], emoji: [] };
}

function plainOf(body: unknown[], words: RefWords) {
    if (!body.every(isPlainBlock)) return null;
    const people: Person[] = [];
    const emoji: NamedPicture[] = [];
    const lines: string[] = [];
    for (const block of readBody(body, words)) {
        if (block.kind !== "text" || block.role !== "paragraph" || block.depth) return null;
        for (const run of block.content) {
            const { text, href, mention, link, picture, ...styles } = run;
            // A person has a page to open, and is still only a name to write.
            if ((link && !mention) || Object.keys(styles).length || (href && href !== text))
                return null;
            if (picture) emoji.push(picture);
            if (!mention) continue;
            if (!mention.userId) return null;
            people.push({ userId: mention.userId, name: text.replace(/^@/, "") });
        }
        lines.push(block.content.map((run) => run.text).join(""));
    }
    return lines.length ? { text: lines.join("\n"), people, emoji } : null;
}
