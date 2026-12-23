import { CATALOGS, pickMessages } from "@/i18n";

const flat = (value: object, prefix = ""): [string, string][] =>
    Object.entries(value).flatMap(([key, v]) =>
        typeof v === "string" ? [[prefix + key, v]] : flat(v as object, `${prefix}${key}.`)
    );

/** The words of a plural's branches, such as `one {Photo}`, are text, not placeholders. */
const placeholders = (text: string) =>
    (text.replace(/\b(one|other)\s*\{/g, "").match(/\{\w+/g) ?? []).sort();

test.each(Object.entries(CATALOGS))("%s has every string, with the same placeholders", (_, m) => {
    const english = Object.fromEntries(flat(CATALOGS.en));
    const entries = flat(m);
    expect(entries.map(([key]) => key).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of entries) {
        expect(text.trim()).not.toBe("");
        expect(placeholders(text)).toEqual(placeholders(english[key]!));
    }
});

test("an unsupported language falls back to English", () => {
    expect(pickMessages("fr")).toBe(CATALOGS.en);
    expect(pickMessages(undefined)).toBe(CATALOGS.en);
    expect(pickMessages("ja")).toBe(CATALOGS.ja);
});
