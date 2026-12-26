/**
 * The notes under a to-do. The web app keeps them as rich text. Here they can be changed as long
 * as they are plain lines: anything else would lose its format.
 */
import { paragraph } from "./capture-server";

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
