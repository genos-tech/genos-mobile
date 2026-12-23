/**
 * Fills `{name}` placeholders and one/other plurals, the same message syntax as the web app:
 * `"{count, plural, one {# task} other {# tasks}}"`.
 *
 * Only `one` and `other` are resolved here, which covers English and Japanese. A language with
 * more plural forms (Arabic) needs `Intl.PluralRules`, which the caller's engine must provide.
 */
const PLURAL = /\{(\w+),\s*plural,\s*((?:\w+\s*\{[^{}]*\}\s*)+)\}/g;
const BRANCH = /(\w+)\s*\{([^{}]*)\}/g;

export function format(template: string, values: Record<string, string | number>): string {
    return template
        .replace(PLURAL, (_match, key: string, branches: string) => {
            const n = Number(values[key] ?? 0);
            const bodies: Record<string, string> = {};
            for (const [, category = "", body = ""] of branches.matchAll(BRANCH)) {
                bodies[category] = body;
            }
            const body = (n === 1 ? bodies.one : bodies.other) ?? bodies.other ?? "";
            return body.replace(/#/g, String(n));
        })
        .replace(/\{(\w+)\}/g, (_match, key: string) =>
            values[key] === undefined ? "" : String(values[key])
        );
}
