/**
 * An answer as a note or a task. The note keeps its headings, lists, code, tables and links, in
 * the blocks of the web editor; the task sheet takes its words, which the person can change.
 */
import type { Api } from "./api";
import { type AskSource, byKey, cite, pathOf, SOURCE_SCHEME, wordsOf } from "./ask-sources";
import type { Block, Inline } from "./body";
import { paragraph } from "./capture-server";
import { readMarkdown } from "./markdown";

/** As on the web. */
const TITLE_MAX = 80;
const QUESTION_MAX = 200;

const short = (text: string, max: number) => {
    const letters = Array.from(text.replace(/\s+/g, " ").trim());
    return letters.length > max
        ? `${letters
              .slice(0, max - 1)
              .join("")
              .trimEnd()}…`
        : letters.join("");
};

export const answerTitle = (question: string, fallback: string) =>
    short(question, TITLE_MAX) || fallback;

export interface Saved {
    question: string;
    answer: string;
    sources: AskSource[];
}

/** What an answer is called in a text, where a source is named. */
export type NameOf = (source: AskSource) => string;

const PROPS = { textColor: "default", textAlignment: "left", backgroundColor: "default" };

const block = (type: string, content: unknown, more: object = {}) => ({
    type,
    props: { ...PROPS, ...more },
    content,
    children: [] as object[],
});

/** `web`: the website's address, such as "https://genosai.dev". */
function inline(runs: Inline[], web: string): object[] {
    return runs.map((run) => {
        const styles = {
            ...(run.bold && { bold: true }),
            ...(run.italic && { italic: true }),
            ...(run.strike && { strike: true }),
            ...(run.code && { code: true }),
        };
        const text = { type: "text", text: run.text, styles };
        const path = run.target && "web" in run.target ? run.target.web : null;
        const href = run.href ?? (path ? `${web}${path}` : null);
        return href ? { type: "link", href, content: [text] } : text;
    });
}

function toBlock(one: Block, web: string): { type: string } & Record<string, unknown> {
    switch (one.kind) {
        case "code":
            return {
                type: "codeBlock",
                props: { language: "text" },
                content: [{ type: "text", text: one.code, styles: {} }],
                children: [],
            };
        case "table":
            return {
                type: "table",
                props: { textColor: "default" },
                content: {
                    type: "tableContent",
                    rows: one.rows.map((cells) => ({
                        cells: cells.map((cell) => inline(cell, web)),
                    })),
                },
                children: [],
            };
        case "divider":
            return { type: "divider", props: {}, children: [] };
        case "media":
            return paragraph(one.url);
        case "text": {
            const content = inline(one.content, web);
            switch (one.role) {
                case "heading":
                    return block("heading", content, { level: Math.min(one.level ?? 1, 3) });
                case "bullet":
                    return block("bulletListItem", content);
                case "number":
                    return block("numberedListItem", content);
                case "check":
                    return block("checkListItem", content, { checked: !!one.checked });
                case "quote":
                    return block("quote", content);
                default:
                    return block("paragraph", content);
            }
        }
    }
}

/**
 * The note's blocks: the question it answers in one quiet line, then the answer. A line that
 * stood under another one stays under it.
 */
export function noteBlocks(
    { question, answer, sources }: Saved,
    { intro, nameOf, web }: { intro: (question: string) => string; nameOf: NameOf; web: string }
): object[] {
    const known = byKey(sources);
    const blocks = readMarkdown(cite(answer, known, nameOf), {
        link(href) {
            if (!href.startsWith(SOURCE_SCHEME)) return null;
            const source = known.get(href.slice(SOURCE_SCHEME.length));
            const path = source && pathOf(source);
            // Also what has a screen here: the note is read on the web too.
            return path ? { target: { web: path } } : null;
        },
    });
    const top: object[] = [];
    const asked = short(question, QUESTION_MAX);
    if (asked) {
        top.push(
            block("paragraph", [
                { type: "text", text: intro(asked), styles: { italic: true, textColor: "gray" } },
            ])
        );
    }
    const parents: { depth: number; children: object[] }[] = [{ depth: -1, children: top }];
    for (const one of blocks) {
        const made = toBlock(one, web) as { children?: object[] };
        while (parents.at(-1)!.depth >= one.depth) parents.pop();
        parents.at(-1)!.children.push(made);
        if (made.children) parents.push({ depth: one.depth, children: made.children });
    }
    return top;
}

/**
 * Saves the answer in My Notes, and gives the note's id. `key` is a UUID: sent again with the same
 * one, the server gives the note that the first request made.
 */
export async function saveNote(
    api: Api,
    { teamId, userId }: { teamId: string; userId: string },
    { key, title, body }: { key: string; title: string; body: object[] }
): Promise<string> {
    const made = await api.post<{ noteId?: unknown } | null>("/api/v2/note/personal/", {
        correlation_id: key,
        team_id: teamId,
        user_id: userId,
        parent_note_id: null,
        folder_id: null,
        title,
        body,
    });
    if (made?.noteId == null) throw new Error("no note");
    return String(made.noteId);
}

/** The words for the sheet that makes a task: the question as its title, then the answer. */
export function taskText(
    { question, answer, sources }: Saved,
    { nameOf, fallback }: { nameOf: NameOf; fallback: string }
): string {
    const words = wordsOf(answer, byKey(sources), nameOf)
        // Marks of Markdown would stand in the task as they are.
        .replace(/^#{1,6}[ \t]+/gm, "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/__(.+?)__/g, "$1")
        .replace(/^```.*$/gm, "")
        .trim();
    return `${answerTitle(question, fallback)}\n${words}`;
}
