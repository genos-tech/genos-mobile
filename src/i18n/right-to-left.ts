import type { Strings } from "./types";

/** An invisible letter that reads from right to left (the "right-to-left mark"). */
const RLM = "\u200F";
const ARABIC = /\p{sc=Arabic}/u;
/** The first letter is Latin, or is that of a name or number put into the line. */
const STARTS_LEFT = /^[^\p{L}{]*(\{|\p{sc=Latin})/u;

/**
 * Marks Arabic lines so that iOS lays them out right to left. Without it a line takes the direction
 * of its first letter ("Genos …", "{name} …"), and two names side by side ("{name} {place}") read
 * in the wrong order when both are in Latin letters.
 */
export function rightToLeft<T extends object>(words: T): Strings<T> {
    return Object.fromEntries(
        Object.entries(words).map(([key, value]: [string, string | object]) => {
            if (typeof value !== "string") return [key, rightToLeft(value)];
            const apart = value.replace(/\} +(?=\{)/g, (gap) => `}${RLM}${gap.slice(1)}`);
            return [key, ARABIC.test(apart) && STARTS_LEFT.test(apart) ? RLM + apart : apart];
        })
    ) as Strings<T>;
}
