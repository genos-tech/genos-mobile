/**
 * The real mentions and links of some words, so that a short line can colour them as a sent message
 * does. Only what was chosen while writing counts: a word that merely starts with "@" or "#" is a
 * word. A mark is the words it shows, such as "@Ben Ito" or "#MIP-12 · Title".
 */
import { inlineText, type RefWords } from "./body";
import { decode, RICH } from "./rich";

/** No editor makes anything this deep. */
const DEEPEST = 40;

const NAMING = new Set([
    "mention",
    "mentionGroup",
    "hashTask",
    "hashNote",
    "hashChat",
    "hashProject",
]);

/** The marks of a message body, or of any part of one. */
export function bodyMarks(body: unknown, words: RefWords): string[] {
    const found = new Set<string>();
    const walk = (value: unknown, depth: number) => {
        if (!value || typeof value !== "object" || depth > DEEPEST) return;
        if (!Array.isArray(value) && NAMING.has(String((value as { type?: unknown }).type))) {
            const shown = inlineText(value, words);
            if (shown) found.add(shown);
            return;
        }
        // Blocks, their content and children, and the cells of a table.
        for (const inside of Object.values(value)) walk(inside, depth + 1);
    };
    walk(body, 0);
    return [...found];
}

/** The marks of a draft as it is kept. Plain words hold none. */
export function draftMarks(draft: string): string[] {
    if (!draft.startsWith(RICH)) return [];
    const found = [...draft.matchAll(/<mention\b[^>]*>([^<]*)<\/mention>/g)].map((one) =>
        decode(one[1]!)
    );
    return [...new Set(found.filter((shown) => /^[@#]/.test(shown)))];
}

const WORD_BEFORE = /[A-Za-z0-9._-]/;
const LATIN = /[A-Za-z0-9_]/;

/** Where the marks stand in the words, first to last, none over another. */
export function findMarks(
    text: string,
    marks: readonly string[]
): { from: number; to: number; sign: "@" | "#" }[] {
    // Almost every line names nothing.
    if (!marks.length || !/[@#]/.test(text)) return [];
    const longestFirst = [...marks].sort((a, b) => b.length - a.length);
    const found: { from: number; to: number; sign: "@" | "#" }[] = [];
    for (let at = 0; at < text.length; at++) {
        const sign = text[at];
        if (sign !== "@" && sign !== "#") continue;
        // "me@Ben" is an address; two mentions side by side are two mentions.
        if (found.at(-1)?.to !== at && WORD_BEFORE.test(text[at - 1] ?? "")) continue;
        const mark = longestFirst.find((one) => {
            if (!text.startsWith(one, at)) return false;
            // "@Ben" is not in "@Benedict". Languages without spaces go straight on.
            return !LATIN.test(text[at + one.length] ?? "") || !LATIN.test(one.at(-1)!);
        });
        if (!mark) continue;
        found.push({ from: at, to: at + mark.length, sign });
        at += mark.length - 1;
    }
    return found;
}
