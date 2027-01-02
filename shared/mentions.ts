/** Naming a person while typing: "@" opens the choice, and the sent message carries who was meant. */

import { AI_APP_ID } from "./ai-asks";

export interface Person {
    /** A second line in the list of choices, when it is not a person of the chat. */
    detail?: string;
    userId: string;
    name: string;
}

/** Letters and digits of any language. */
const WORD = /[\p{L}\p{N}]/u;
/** A name is found by its first letters; after this many it is just text. */
const LONGEST_QUERY = 30;

/** What is being typed after an "@" that ends at the cursor. */
export function mentionQuery(
    text: string,
    cursor: number
): { from: number; query: string } | null {
    if (cursor < 1) return null;
    const from = text.lastIndexOf("@", cursor - 1);
    if (from < 0 || cursor - from - 1 > LONGEST_QUERY) return null;
    // "ben@example.com" is an address.
    if (from > 0 && /[A-Za-z0-9._-]/.test(text[from - 1]!)) return null;
    // Neither is "https://example.com/@ben" a name.
    if (/https?:\/\/\S*$/i.test(text.slice(0, from))) return null;
    const query = text.slice(from + 1, cursor);
    return /^\s|[\n@]/.test(query) ? null : { from, query };
}

/** Names with a part that starts with the query, those that start with it themselves first. */
export function matchPeople(people: Person[], query: string): Person[] {
    const wanted = query.toLocaleLowerCase();
    const rank = ({ userId, name }: Person) => {
        const lower = name.toLocaleLowerCase();
        const found = lower.startsWith(wanted)
            ? 0
            : lower.split(/\s+/).some((part) => part.startsWith(wanted))
              ? 1
              : 2;
        // "AI app" stands first wherever it fits.
        return userId === AI_APP_ID && found < 2 ? -1 : found;
    };
    return people
        .map((person) => ({ person, rank: rank(person) }))
        .filter((one) => one.rank < 2)
        .sort((a, b) => a.rank - b.rank || a.person.name.localeCompare(b.person.name))
        .map((one) => one.person);
}

/** The text with the person in place of what was typed, and where the cursor goes. */
export function insertMention(
    text: string,
    cursor: number,
    person: Person
): { text: string; cursor: number } {
    const at = mentionQuery(text, cursor);
    if (!at) return { text, cursor };
    const before = `${text.slice(0, at.from)}@${person.name} `;
    return { text: before + text.slice(cursor).replace(/^ /, ""), cursor: before.length };
}

/**
 * The parts of a line that name someone. `people` in order of preference: of two with the same
 * name the first is meant, which is the one that was chosen.
 */
export function splitMentions(line: string, people: Person[]): (string | Person)[] {
    const longestFirst = people
        .filter((p) => p.name)
        .sort((a, b) => b.name.length - a.name.length);
    const parts: (string | Person)[] = [];
    let plain = "";
    let i = 0;
    while (i < line.length) {
        const person =
            line[i] === "@" && !(i > 0 && /[A-Za-z0-9._-]/.test(line[i - 1]!))
                ? longestFirst.find(({ name }) => {
                      if (!line.startsWith(name, i + 1)) return false;
                      const [after] = line.slice(i + 1 + name.length);
                      // "@Ben" is not in "@Benedict". Languages without spaces go straight on.
                      return !after || !WORD.test(after) || !/[A-Za-z0-9]$/.test(name);
                  })
                : undefined;
        if (!person) {
            plain += line[i++];
            continue;
        }
        if (plain) parts.push(plain);
        plain = "";
        parts.push(person);
        i += 1 + person.name.length;
    }
    if (plain) parts.push(plain);
    return parts;
}
