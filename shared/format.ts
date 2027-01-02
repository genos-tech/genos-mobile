/**
 * Fills `{name}` placeholders and plurals, the same message syntax as the web app:
 * `"{count, plural, one {# task} other {# tasks}}"`.
 *
 * A message with only `one` and `other` takes "one" for exactly 1, in every language. A message
 * that names more (`two`, `few`, `many`) is Arabic, the only language of the app that does, and
 * is resolved by Arabic's rules: the phone's engine has no `Intl.PluralRules`.
 */
const PLURAL = /\{(\w+),\s*plural,\s*((?:\w+\s*\{[^{}]*\}\s*)+)\}/g;
const BRANCH = /(\w+)\s*\{([^{}]*)\}/g;

/** As CLDR has them for Arabic, for whole numbers. */
function arabicForm(n: number): string {
    if (n === 0) return "zero";
    if (n === 1) return "one";
    if (n === 2) return "two";
    if (n % 100 >= 3 && n % 100 <= 10) return "few";
    return n % 100 >= 11 ? "many" : "other";
}

export function format(template: string, values: Record<string, string | number>): string {
    return template
        .replace(PLURAL, (_match, key: string, branches: string) => {
            const n = Number(values[key] ?? 0);
            const bodies: Record<string, string> = {};
            for (const [, category = "", body = ""] of branches.matchAll(BRANCH)) {
                bodies[category] = body;
            }
            const simple = Object.keys(bodies).every((form) => form === "one" || form === "other");
            const form = simple ? (n === 1 ? "one" : "other") : arabicForm(n);
            const body = bodies[form] ?? bodies.other ?? "";
            return body.replace(/#/g, String(n));
        })
        .replace(/\{(\w+)\}/g, (_match, key: string) =>
            values[key] === undefined ? "" : String(values[key])
        );
}

/** At most `most` characters, ending in "…" when some were left out. Never half an emoji. */
export function clip(text: string, most: number): string {
    const letters = Array.from(text.trim());
    return letters.length > most
        ? `${letters
              .slice(0, most - 1)
              .join("")
              .trimEnd()}…`
        : text.trim();
}
