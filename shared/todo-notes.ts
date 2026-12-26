/**
 * The notes under a to-do. The web app keeps them as rich text. Here they can be changed as long
 * as they are plain lines: anything else would lose its format.
 */
import { paragraph } from "./capture-server";
import type { AppLink } from "./links";
import { openable } from "./safe-link";

const PLAIN: Record<string, unknown> = paragraph("").props;

const isPlainProps = (props: unknown) =>
    Object.entries((props ?? {}) as object).every(([name, value]) => value === PLAIN[name]);

/** One line, or null when it is more than words. */
function lineOf(block: unknown): string | null {
    const { type, props, content, children } = (block ?? {}) as Record<string, unknown>;
    if (type !== "paragraph" || !isPlainProps(props)) return null;
    if (Array.isArray(children) && children.length) return null;
    if (content === undefined || typeof content === "string") return content ?? "";
    if (!Array.isArray(content)) return null;
    let line = "";
    for (const part of content as Record<string, unknown>[]) {
        const styled = Object.values((part.styles ?? {}) as object).some(Boolean);
        if (part.type !== "text" || styled || typeof part.text !== "string") return null;
        line += part.text;
    }
    return line;
}

/** The notes as they can be typed, or null when that would lose something. */
export function plainNotes(notes: unknown[] | null): string | null {
    const lines = (notes ?? []).map(lineOf);
    if (lines.includes(null)) return null;
    // The web's editor always leaves an empty line at the end.
    return lines.join("\n").trimEnd();
}

export const notesOf = (text: string): unknown[] | null =>
    text.trim() ? text.trimEnd().split(/\r?\n/).map(paragraph) : null;

export interface TodoSource {
    /** Such as "From DM", in the language in which it was made. */
    from: string;
    href: string;
    link: Extract<AppLink, { screen: "chat" | "task" }>;
    block: unknown;
    /** The notes without it. */
    rest: unknown[];
}

const parts = (value: unknown) =>
    Array.isArray(value) ? (value as Record<string, unknown>[]) : [];

/**
 * What a to-do was made from. The web app and this one write the way back to a message in the same
 * way under the notes: "From DM: " in italics and its address. A line that somebody typed, or one
 * with more lines under it, stays among the notes.
 */
export function sourceOf(notes: unknown[] | null): TodoSource | null {
    for (const block of [...(notes ?? [])].reverse()) {
        const { type, content, children } = (block ?? {}) as Record<string, unknown>;
        const [words, address, ...others] = parts(content);
        if (type !== "paragraph" || others.length || parts(children).length) continue;
        if (address?.type !== "link") continue;
        if ((words?.styles as Record<string, unknown> | undefined)?.italic !== true) continue;
        const { href } = address;
        const from = /^(.+): $/.exec(typeof words?.text === "string" ? words.text : "")?.[1];
        const isBare =
            parts(address.content)
                .map(({ text }) => text)
                .join("") === href;
        const target = from && isBare && typeof href === "string" ? openable(href) : null;
        const link = target && "app" in target ? target.app : null;
        if (link?.screen !== "chat" && link?.screen !== "task") continue;
        return {
            from: from!,
            href: href as string,
            link,
            block,
            rest: notes!.filter((one) => one !== block),
        };
    }
    return null;
}
