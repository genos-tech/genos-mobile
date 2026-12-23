/** Turns typed text into the web editor's block format. */

/** Japanese and Chinese go on without a space, and are not part of an address as it is copied. */
const ADDRESS = /https?:\/\/[^\s<>"'`\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+/gi;
/** What follows an address in a sentence and is not part of it. */
const AFTER = /[.,;:!?。、，．！？」』）\]}]+$/;

type TextPart = { type: "text"; text: string; styles: Record<string, never> };
type Part = TextPart | { type: "link"; href: string; content: TextPart[] };

const plain = (text: string): TextPart => ({ type: "text", text, styles: {} });

function parts(line: string): Part[] {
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
        if (match.index > from) found.push(plain(line.slice(from, match.index)));
        found.push({ type: "link", href: address, content: [plain(address)] });
        from = match.index + address.length;
    }
    if (from < line.length) found.push(plain(line.slice(from)));
    return found;
}

/** Null when there is nothing to send. Every line is a paragraph, as in the web editor. */
export function compose(typed: string): { body: unknown[]; bodyText: string } | null {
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
            content: parts(line),
            children: [],
        })),
        // Shown where there is room for one line only.
        bodyText: lines[0]!.trim(),
    };
}
