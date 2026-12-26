/**
 * What a person writes about themselves, with the same small part of Markdown as on the web
 * (`ProfileMarkdown`): bold, italic, lists, links and code in a line. Signs of anything bigger
 * leave plain text, and a picture is left out, so that opening a page asks no foreign server.
 */
import type { Block, Inline } from "./body";
import { readMarkdown } from "./markdown";

const PICTURE = /!\[(?:\\.|[^\]\\])*\]\((?:[^()\s]|\([^()\s]*\)|\s)*\)/g;

export function readProfileText(source: string): Block[] {
    const text = (from: Block, content: Inline[], row = ""): Block[] =>
        content.length
            ? [{ key: from.key + row, depth: 0, kind: "text", role: "paragraph", content }]
            : [];
    return readMarkdown(source.replace(PICTURE, "")).flatMap((block): Block[] => {
        switch (block.kind) {
            case "text":
                return ["paragraph", "bullet", "number", "check"].includes(block.role)
                    ? [block]
                    : text(block, block.content);
            case "code":
                return text(block, [{ text: block.code }]);
            case "table":
                return block.rows.flatMap((row, index) =>
                    text(
                        block,
                        row.flatMap((cell, at) => (at ? [{ text: " " }, ...cell] : cell)),
                        `-${index}`
                    )
                );
            default:
                return [];
        }
    });
}
