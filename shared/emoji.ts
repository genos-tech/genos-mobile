/**
 * Emoji: the same list as the web app's picker, the team's own ones, and the quick reactions.
 * The list itself is passed in, as emoji-mart writes it.
 */

/** An emoji of the team: a picture, written in text as `:name:`. */
export interface TeamEmoji {
    name: string;
    url: string;
    /** One of the set every team has, not uploaded by this one. */
    builtIn: boolean;
}

/** What emoji-mart knows about one. */
export interface Listed {
    id: string;
    name: string;
    keywords?: string[];
    skins: { native: string }[];
}

export interface EmojiList {
    categories: { id: string; emojis: string[] }[];
    emojis: Record<string, Listed>;
}

/** One cell of a picker. */
export interface Choice {
    /** What is written into a reaction or a text: the emoji itself, or `:name:`. */
    value: string;
    /** The other skin colours, the plain one first. */
    tones?: string[];
    /** What it is found by, in lower case. */
    words: string[];
}

export interface Section {
    id: string;
    choices: Choice[];
}

/** As many as the web server takes in a name. */
const NAME = /^:([a-z0-9_+-]{1,50}):$/;
export const shortcode = (name: string) => `:${name}:`;
/** The name in `:name:`, or null for anything else. */
export const nameOf = (value: string): string | null => NAME.exec(value)?.[1] ?? null;

/**
 * One way of writing for words and for what is typed: lower case, one width, and katakana as
 * hiragana (a Japanese keyboard gives hiragana until the word is converted).
 */
const folded = (text: string) =>
    /^[\x00-\x7F]*$/.test(text)
        ? text.toLowerCase()
        : text
              .normalize("NFKC")
              .toLowerCase()
              .replace(/[\u30A1-\u30F6]/g, (kana) =>
                  String.fromCharCode(kana.charCodeAt(0) - 0x60)
              );

/** Holds kana or a Chinese character. */
export const isJapanese = (text: string) => /[\u3040-\u30FF\u3400-\u9FFF\uFF66-\uFF9F]/.test(text);

const wordsOf = (...texts: string[]) => [
    ...new Set(
        texts.flatMap((text) => {
            const lower = folded(text);
            return [lower, ...lower.split(/[\s_+-]+/)].filter(Boolean);
        })
    ),
];

export function listed(list: EmojiList): Section[] {
    return list.categories.map(({ id, emojis }) => ({
        id,
        choices: emojis.flatMap((key): Choice[] => {
            const one = list.emojis[key];
            const tones = one?.skins.map((skin) => skin.native) ?? [];
            if (!one || !tones[0]) return [];
            return [
                {
                    value: tones[0],
                    ...(tones.length > 1 && { tones }),
                    words: wordsOf(one.id, one.name, ...(one.keywords ?? [])),
                },
            ];
        }),
    }));
}

/** The team's own first: they are the fewest, and the reason to look there. */
export function teamChoices(team: TeamEmoji[]): Choice[] {
    return [...team]
        .sort((a, b) => Number(a.builtIn) - Number(b.builtIn) || a.name.localeCompare(b.name))
        .map(({ name }) => ({ value: shortcode(name), words: wordsOf(name) }));
}

/**
 * The same choices, also found by the words of another language: by emoji (without the mark
 * that asks for its picture form), separated by `|`.
 */
export function withWords(
    sections: Section[],
    more: Readonly<Record<string, string | undefined>>
): Section[] {
    return sections.map(({ id, choices }) => ({
        id,
        choices: choices.map((choice) => {
            const extra = more[choice.value.replaceAll("\uFE0F", "")];
            if (!extra) return choice;
            return { ...choice, words: [...choice.words, ...wordsOf(...extra.split("|"))] };
        }),
    }));
}

/** Those with a word that is the query first, then a word that starts with it, then the rest. */
export function searchEmoji(sections: Section[], query: string, most = 120): Choice[] {
    const wanted = folded(query.trim()).replace(/^:|:$/g, "");
    if (!wanted) return [];
    const found: { choice: Choice; rank: number }[] = [];
    const seen = new Set<string>();
    for (const { choices } of sections) {
        for (const choice of choices) {
            if (seen.has(choice.value)) continue;
            const rank =
                choice.value === query.trim() || choice.words.includes(wanted)
                    ? 0
                    : choice.words.some((word) => word.startsWith(wanted))
                      ? 1
                      : choice.words.some((word) => word.includes(wanted))
                        ? 2
                        : 3;
            if (rank === 3) continue;
            seen.add(choice.value);
            found.push({ choice, rank });
        }
    }
    // A stable sort: within a rank the order of the picker stays.
    return found
        .sort((a, b) => a.rank - b.rank)
        .slice(0, most)
        .map(({ choice }) => choice);
}

/** The server's catalog. It comes from outside, so anything odd in it is left out. */
export function readTeamEmoji(answer: unknown): TeamEmoji[] {
    const rows = (answer as { teamEmoji?: unknown } | null)?.teamEmoji;
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row): TeamEmoji[] => {
        const { name, url, isDefault } = (row ?? {}) as Record<string, unknown>;
        if (typeof name !== "string" || typeof url !== "string" || !url) return [];
        if (!nameOf(shortcode(name))) return [];
        return [{ name, url, builtIn: isDefault === true }];
    });
}

/** Offered above the menu of a message by a phone where nothing was chosen. */
export const QUICK_REACTIONS = ["👍", "🎉", "❤️", "👀", "🙏"];

/**
 * The quick reactions: what the person chose on the web (kept in the account), then enough of the
 * phone's own to fill the row.
 */
export function quickReactions(chosen: unknown): string[] {
    const own = Array.isArray(chosen)
        ? chosen.filter(
              (one): one is string => typeof one === "string" && !!one && one.length <= 64
          )
        : [];
    return [...new Set([...own, ...QUICK_REACTIONS])].slice(0, QUICK_REACTIONS.length);
}

/** How many are remembered as used of late. */
const RECENT = 24;

export const usedEmoji = (recent: string[], value: string): string[] =>
    [value, ...recent.filter((one) => one !== value)].slice(0, RECENT);

/** A code inside a text. The closing colon is left, as it may open the next one. */
const INSIDE = /:([a-z0-9_+-]{1,50})(?=:)/g;

export type EmojiPart = string | { name: string; url: string };

/**
 * A line split at the codes of pictures the team has. `urlOf` says which names are pictures:
 * anything else that looks like a code, such as a part of a time, stays as it was written.
 */
export function emojiParts(
    text: string,
    urlOf: (name: string) => string | undefined
): EmojiPart[] {
    const parts: EmojiPart[] = [];
    const codes = new RegExp(INSIDE);
    let done = 0;
    for (let found = codes.exec(text); found; found = codes.exec(text)) {
        const [before, name] = found as unknown as [string, string];
        const url = urlOf(name);
        if (url === undefined) continue;
        if (found.index > done) parts.push(text.slice(done, found.index));
        parts.push({ name, url });
        done = codes.lastIndex = found.index + before.length + 1;
    }
    if (done < text.length) parts.push(text.slice(done));
    return parts;
}

/** The line as it is read out, or written where only text can be: a picture is said by its name. */
export function spokenEmoji(text: string, urlOf: (name: string) => string | undefined): string {
    return emojiParts(text, urlOf)
        .map((part) => (typeof part === "string" ? part : part.name))
        .join("");
}
