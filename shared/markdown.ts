/**
 * Reads the text of an answer, which a model writes in Markdown, into the same blocks a message is
 * drawn with. Everything unknown stays as text, and nothing here throws.
 */
import type { Block, Inline, TextRole, TextStyle } from "./body";

export interface MarkdownOptions {
    /** What an address that is not a web address leads to. Without an answer it is only text. */
    link?: (href: string) => Pick<Inline, "link" | "target"> | null;
    /** Which web and mail addresses are links at all. Left out: every one. */
    opens?: (href: string) => boolean;
    /** The text is still arriving: what is not finished at its end is not shown yet. */
    growing?: boolean;
}

/** Styles inside styles. Nobody writes more, and a made-up text could use up the stack. */
const DEEPEST = 8;
const ESCAPED = /[\\`*_{}[\]()#+\-.!|~<>]/;
const WEB = /https?:\/\/[^\s<>"'`、。，）」]+/y;
const LINK =
    /!?\[((?:\\.|\[[^[\]]*\]|[^[\]\\])*)\]\(\s*<?((?:[^()\s>]|\([^()\s]*\))*)>?(?:\s+["'][^"']*["'])?\s*\)/y;
const ANGLE = /<(https?:\/\/[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/y;
const BREAK = /<br\s*\/?>/iy;
const MARKS: [string, keyof TextStyle][] = [
    ["**", "bold"],
    ["__", "bold"],
    ["~~", "strike"],
    ["*", "italic"],
    ["_", "italic"],
];

const match = (pattern: RegExp, text: string, at: number) => {
    pattern.lastIndex = at;
    return pattern.exec(text);
};
/** A half-written link at the end. */
const HALF_LINK = /!?\[(?:\[[^[\]]*\]|[^[\]])*(?:\[[^[\]]*|\](?:\([^)]*)?)?$/;
const isWord = (letter: string | undefined) => !!letter && /[\p{L}\p{N}]/u.test(letter);

/** A full stop after an address belongs to the sentence, and so does the end of a bracket. */
function trimAddress(found: string): string {
    const count = (bracket: string) => found.split(bracket).length;
    let open = count(")") - count("(");
    let end = found.length;
    for (; /[.,;:!?*_~)\]]/.test(found[end - 1] ?? ""); end -= 1) {
        if (found[end - 1] !== ")") continue;
        if (open <= 0) break;
        open -= 1;
    }
    return found.slice(0, end);
}

/** Where the style that starts before `from` ends, or -1. */
function closing(text: string, mark: string, from: number): number {
    for (let at = text.indexOf(mark, from); at >= 0; at = text.indexOf(mark, at + 1)) {
        if (text[at - 1] === "\\" || /\s/.test(text[at - 1]!)) continue;
        if (mark.length === 1 && (text[at + 1] === mark || text[at - 1] === mark)) continue;
        // `snake_case_name` has no italics.
        if (mark[0] === "_" && isWord(text[at + mark.length])) continue;
        // The last two of `***` are the end of the bold part.
        if (mark === "**" && text[at + 2] === "*") return at + 1;
        return at;
    }
    return -1;
}

export function readInline(
    text: string,
    options: MarkdownOptions = {},
    style: Partial<Inline> = {},
    depth = 0
): Inline[] {
    const runs: Inline[] = [];
    /** Once a mark has no end, no later one has. */
    const endless = new Set<string>();
    let plain = "";
    const flush = () => {
        if (plain) runs.push({ ...style, text: plain });
        plain = "";
    };
    const inside = (part: string, more: Partial<Inline>) => {
        flush();
        runs.push(...readInline(part, options, { ...style, ...more }, depth + 1));
    };
    let at = 0;
    next: while (at < text.length) {
        const letter = text[at]!;
        if (letter === "\\" && ESCAPED.test(text[at + 1] ?? "")) {
            plain += text[at + 1];
            at += 2;
            continue;
        }
        if (letter === "`") {
            const ticks = /^`+/.exec(text.slice(at, at + 8))![0];
            const end = endless.has(ticks) ? -1 : text.indexOf(ticks, at + ticks.length);
            if (end > 0) {
                flush();
                const code = text.slice(at + ticks.length, end);
                runs.push({ ...style, text: code.trim() || code, code: true });
                at = end + ticks.length;
            } else {
                endless.add(ticks);
                plain += ticks;
                at += ticks.length;
            }
            continue;
        }
        if ((letter === "[" || (letter === "!" && text[at + 1] === "[")) && depth < DEEPEST) {
            const found = match(LINK, text, at);
            if (found) {
                const [whole, label, href] = found as unknown as [string, string, string];
                const known = options.link?.(href);
                const web = /^(https?:|mailto:)/i.test(href) && (options.opens?.(href) ?? true);
                inside(label || (web ? href : ""), known ?? (web ? { href } : {}));
                at += whole.length;
                continue;
            }
        }
        if (letter === "<") {
            const angle = match(ANGLE, text, at);
            const found = angle ?? match(BREAK, text, at);
            if (found) {
                if (angle) {
                    flush();
                    const name = angle[1]!;
                    const href = name.startsWith("http") ? name : `mailto:${name}`;
                    runs.push({
                        ...style,
                        text: name,
                        ...((options.opens?.(href) ?? true) && { href }),
                    });
                } else plain += "\n";
                at += found[0].length;
                continue;
            }
        }
        if (letter === "h" && !style.href && !/[a-z\d]/i.test(text[at - 1] ?? "")) {
            const found = match(WEB, text, at);
            if (found) {
                const href = trimAddress(found[0]);
                flush();
                runs.push({
                    ...style,
                    text: href,
                    ...((options.opens?.(href) ?? true) && { href }),
                });
                at += href.length;
                continue;
            }
        }
        if (depth < DEEPEST && "*_~".includes(letter)) {
            for (const [mark, name] of MARKS) {
                if (!text.startsWith(mark, at) || endless.has(mark)) continue;
                const from = at + mark.length;
                if (!text[from] || /\s/.test(text[from])) continue;
                if (mark[0] === "_" && isWord(text[at - 1])) continue;
                const end = closing(text, mark, from + 1);
                if (end < 0) {
                    endless.add(mark);
                    continue;
                }
                inside(text.slice(from, end), { [name]: true });
                at = end + mark.length;
                continue next;
            }
            // The whole row of marks, so `**` is not read again as `*`.
            const row = /^[*_~]+/.exec(text.slice(at, at + 64))![0];
            plain += row;
            at += row.length;
            continue;
        }
        plain += letter;
        at += 1;
    }
    flush();
    return runs;
}

/** A line such as "```npm test``` runs it" only begins with code. */
const FENCE = /^(\s*)(`{3,}(?!.*`)|~{3,})/;
const FENCE_END = /^\s*(`{3,}|~{3,})\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*)$/;
const DIVIDER = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)(?:([-*+•])|(\d{1,9})[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
const QUOTE = /^ {0,3}>\s?/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string): string[] =>
    line
        .trim()
        .replace(/^\||(?<!\\)\|$/g, "")
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim().replaceAll("\\|", "|"));

const isTable = (line: string, next = ""): boolean =>
    line.includes("|") && TABLE_LINE.test(next) && cells(line).length === cells(next).length;

/** Whether the text ends inside a block of code. */
function endsInCode(lines: string[]): boolean {
    let fence: string | undefined;
    for (const line of lines) {
        if (!fence) fence = FENCE.exec(line)?.[2];
        else if (FENCE_END.exec(line)?.[1]!.startsWith(fence)) fence = undefined;
    }
    return !!fence;
}

/** Leaves out what is only half there: a link without its end, or a mark without its text. */
function finished(text: string): string {
    const start = text.lastIndexOf("\n") + 1;
    let last = text.slice(start).replace(HALF_LINK, "");
    last = last.replace(/[*_~`]+$/, "");
    for (const mark of ["`", "**"]) {
        // An end is added, so the words have their look from the start.
        if (last.split(mark).length % 2 === 0) last = `${last.trimEnd()}${mark}`;
    }
    return text.slice(0, start) + last;
}

export function readMarkdown(source: string, options: MarkdownOptions = {}): Block[] {
    const whole = source.replace(/\r\n?/g, "\n");
    let lines = whole.split("\n");
    if (options.growing && !endsInCode(lines)) lines = finished(whole).split("\n");
    const blocks: Block[] = [];
    const key = () => String(blocks.length);
    /** The lists that are open, from the outside in. */
    let lists: { indent: number; number: number }[] = [];
    /** Lines that belong together and are not read yet. */
    let open: { role: TextRole; depth: number; lines: string[]; more?: object } | null = null;

    const close = () => {
        if (!open) return;
        // Two spaces or a backslash at the end of a line keep the line break.
        const text = open.lines
            .map((line) => line.replace(/(?: {2,}|\\)$/, "<br>").trimStart())
            .join("\n")
            .replace(/<br>\n/g, "<br>")
            .replace(/\n/g, " ")
            .trim();
        const { role, depth, more } = open;
        open = null;
        const content = readInline(text, options);
        if (!content.length && role === "paragraph") return;
        blocks.push({ key: key(), depth, kind: "text", role, ...more, content });
    };

    for (let at = 0; at < lines.length; at += 1) {
        const line = lines[at]!;
        const [, before = "", fence] = FENCE.exec(line) ?? [];
        if (fence) {
            close();
            const code: string[] = [];
            for (at += 1; at < lines.length; at += 1) {
                if (FENCE_END.exec(lines[at]!)?.[1]!.startsWith(fence)) break;
                // Code under an item stands as far in as the item, which is no part of it.
                const space = /^\s*/.exec(lines[at]!)![0].length;
                code.push(lines[at]!.slice(Math.min(space, before.length)));
            }
            blocks.push({
                key: key(),
                depth: lists.length,
                kind: "code",
                code: code.join("\n"),
            });
            continue;
        }
        if (!line.trim()) {
            close();
            continue;
        }
        const item = ITEM.exec(line);
        if (DIVIDER.test(line)) {
            close();
            lists = [];
            blocks.push({ key: key(), depth: 0, kind: "divider" });
        } else if (item) {
            close();
            const [, space, bullet, number, tick, text] = item;
            const indent = space!.replaceAll("\t", "    ").length;
            while (lists.length && lists.at(-1)!.indent > indent) lists.pop();
            let list = lists.at(-1);
            // One more space is no deeper list, only an untidy one.
            if (!list || indent >= list.indent + 2) {
                list = { indent, number: 0 };
                lists.push(list);
            }
            list.number = bullet ? 0 : list.number ? list.number + 1 : Number(number);
            open = {
                role: tick ? "check" : bullet ? "bullet" : "number",
                depth: lists.length - 1,
                lines: [text!],
                more: tick
                    ? { checked: tick !== " " }
                    : bullet
                      ? undefined
                      : { number: list.number },
            };
        } else if (HEADING.test(line)) {
            close();
            lists = [];
            const [, signs, title] = HEADING.exec(line)!;
            // Signs at the end only repeat those at the start, but "C#" is a name.
            const text = title!.trimEnd().replace(/(?:^|\s)#+$/, "");
            open = { role: "heading", depth: 0, lines: [text], more: { level: signs!.length } };
            close();
        } else if (QUOTE.test(line)) {
            const quoted = line.replace(QUOTE, "");
            if (!quoted.trim()) {
                close();
                continue;
            }
            const isItem = ITEM.test(quoted);
            const text = isItem ? quoted.replace(/^\s*[-*+]\s/, "• ") : quoted;
            if (isItem && open?.role === "quote") open.lines.push(`${open.lines.pop()}<br>`);
            if (open?.role !== "quote") {
                close();
                open = { role: "quote", depth: 0, lines: [] };
            }
            open.lines.push(text);
        } else if (isTable(line, lines[at + 1])) {
            close();
            const head = cells(line);
            const rows = [head];
            for (at += 2; at < lines.length && lines[at]!.includes("|"); at += 1) {
                rows.push(cells(lines[at]!).slice(0, head.length));
            }
            at -= 1;
            blocks.push({
                key: key(),
                depth: 0,
                kind: "table",
                header: true,
                rows: rows.map((row) => row.map((cell) => readInline(cell, options))),
            });
        } else if (open) {
            open.lines.push(line);
        } else {
            // Text under an item, after an empty line, still belongs to it.
            if (!/^\s{2,}/.test(line)) lists = [];
            open = { role: "paragraph", depth: lists.length, lines: [line] };
        }
    }
    close();
    return blocks;
}
