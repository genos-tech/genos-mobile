/** Turns typed text into the web editor's block format, and back. */
import { readBody, type RefWords } from "./body";
import { type Person, splitMentions } from "./mentions";

/** Japanese and Chinese go on without a space, and are not part of an address as it is copied. */
const ADDRESS = /https?:\/\/[^\s<>"'`\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+/gi;
/** What follows an address in a sentence and is not part of it. */
const AFTER = /[.,;:!?。、，．！？」』）\]}]+$/;

type TextPart = { type: "text"; text: string; styles: Record<string, never> };
type Part =
    | TextPart
    | { type: "link"; href: string; content: TextPart[] }
    | { type: "mention"; props: { userId: string; userName: string } };

const plain = (text: string): TextPart => ({ type: "text", text, styles: {} });

const named = (text: string, people: Person[]): Part[] =>
    splitMentions(text, people).map((part) =>
        typeof part === "string"
            ? plain(part)
            : { type: "mention", props: { userId: part.userId, userName: part.name } }
    );

/** Addresses first: "https://example.com/@Ben" names nobody. */
function parts(line: string, people: Person[]): Part[] {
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
        if (match.index > from) found.push(...named(line.slice(from, match.index), people));
        found.push({ type: "link", href: address, content: [plain(address)] });
        from = match.index + address.length;
    }
    if (from < line.length) found.push(...named(line.slice(from), people));
    return found;
}

/** Null when there is nothing to send. Every line is a paragraph, as in the web editor. */
export function compose(
    typed: string,
    people: Person[] = []
): { body: unknown[]; bodyText: string } | null {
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
            content: parts(line, people),
            children: [],
        })),
        // Shown where there is room for one line only.
        bodyText: lines[0]!.trim(),
    };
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
    return type === "mention" && !!(props as Raw | undefined)?.userId;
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
 * The text of a message for the message field, with the people it names. Null when the field could
 * not give the same message back, such as one with a list or bold words: editing it here would
 * lose them.
 */
export function editable(
    body: unknown,
    words: RefWords
): { text: string; people: Person[] } | null {
    if (!Array.isArray(body) || !body.every(isPlainBlock)) return null;
    const people: Person[] = [];
    const lines: string[] = [];
    for (const block of readBody(body, words)) {
        if (block.kind !== "text" || block.role !== "paragraph" || block.depth) return null;
        for (const run of block.content) {
            const { text, href, mention, link, ...styles } = run;
            if (link || Object.keys(styles).length || (href && href !== text)) return null;
            if (!mention) continue;
            if (!mention.userId) return null;
            people.push({ userId: mention.userId, name: text.replace(/^@/, "") });
        }
        lines.push(block.content.map((run) => run.text).join(""));
    }
    return lines.length ? { text: lines.join("\n"), people } : null;
}
