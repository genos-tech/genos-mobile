/** The emoji of the web app's picker, read when they are first needed. */
import { type EmojiList, listed, type Section } from "@shared/emoji";

let sections: Section[] | null = null;

export function allEmoji(): Section[] {
    // The list is large, so it is not read at the start of the app.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sections ??= listed(require("@emoji-mart/data") as EmojiList);
    return sections;
}

/** Japanese words for them (`scripts/emoji-japanese.mjs`), read the first time one is typed. */
export function japaneseWords(): Record<string, string | undefined> {
    return require("./japanese.json") as Record<string, string>;
}
