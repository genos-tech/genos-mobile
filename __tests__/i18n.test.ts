import { appLocale, CATALOGS, pickMessages } from "@/i18n";

const flat = (value: object, prefix = ""): [string, string][] =>
    Object.entries(value).flatMap(([key, v]) =>
        typeof v === "string" ? [[prefix + key, v]] : flat(v as object, `${prefix}${key}.`)
    );

/** The words of a plural's branches, such as `one {Photo}`, are text, not placeholders. */
const BRANCH = /(?<!\b(?:one|two|few|many|other)\s*)\{\w+/g;
/** Each once: a language with more forms may name a value in each of them. */
const placeholders = (text: string) => [...new Set(text.match(BRANCH) ?? [])].sort();

test.each(Object.entries(CATALOGS))("%s has every string, with the same placeholders", (_, m) => {
    const english = Object.fromEntries(flat(CATALOGS.en));
    const entries = flat(m);
    expect(entries.map(([key]) => key).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of entries) {
        expect(text.trim()).not.toBe("");
        expect(placeholders(text)).toEqual(placeholders(english[key]!));
    }
});

/** Names, which no language translates. */
const NAMES = ["GIF", "AI"];

/** What a language writes the same as English. Add a word here only after looking at it. */
const SAME: Record<string, string[]> = {
    ja: [
        // The web keeps these words of a status in English (MIP-2934).
        "Open",
        "Blocked",
        "Pending",
        "Closed",
        "Rejected",
        "Deleted",
        "To-Do",
    ],
    es: [
        "Chats",
        "Chat",
        "chat",
        "Audio",
        "Emoji",
        "Sprint",
        "Normal",
        "Editor",
        "Color",
        "Magenta",
        "Coral",
        "Beige",
        "Chocolate",
        "Huddles",
    ],
    fr: [
        "Mentions",
        "Huddles",
        "Standard (720p)",
        "30 minutes",
        "Audio",
        "Chat",
        "Chats",
        "Code",
        "Description",
        "Effort",
        "Emoji",
        "Message",
        "Messages",
        "Minimal",
        "Note",
        "Notes",
        "Notifications",
        "Orange",
        "Photo",
        "Photos",
        "Question",
        "Sources",
        "Sprint",
        "note",
        "via {app}",
        "{at}, {count, plural, one {# question} other {# questions}}",
        "{count, plural, one {Photo} other {# photos}}",
        "{count, plural, one {# note} other {# notes}}",
        "{count, plural, one {# photo} other {# photos}}",
        "To-do",
        "Cyan",
        "Indigo",
        "Magenta",
        "Olive",
        "Turquoise",
        "Beige",
    ],
};

/** Letters beside the placeholders: a line of placeholders alone has nothing to translate. */
const hasWords = (text: string) => /[A-Za-z]{2}/.test(text.replace(/\{\w+\}/g, ""));

test.each(Object.entries(CATALOGS).filter(([code]) => code !== "en"))(
    "%s has no English left by accident",
    (code, messages) => {
        const english = Object.fromEntries(flat(CATALOGS.en));
        const same = flat(messages)
            .filter(([key, text]) => text === english[key] && hasWords(text))
            .map(([, text]) => text);
        const allowed = [...NAMES, ...(SAME[code] ?? [])];
        expect([...new Set(same)].filter((text) => !allowed.includes(text))).toEqual([]);
    }
);

/** Its own letters, in nearly every message: what is left in English would have none. */
const SCRIPTS = {
    ja: /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u,
    zh: /\p{sc=Han}/u,
    hi: /\p{sc=Devanagari}/u,
    ar: /\p{sc=Arabic}/u,
};

test.each(Object.entries(SCRIPTS))("%s is written in its own letters", (code, letters) => {
    const messages = CATALOGS[code as keyof typeof CATALOGS];
    const words = flat(messages).filter(([, text]) => /[A-Za-z]{2}/.test(text));
    // What is left has only names and placeholders, or is one of the words kept in English.
    const bare = (text: string) =>
        text.replace(
            /\{[^{}]*\}|\b(Genos|Google|Apple|GitHub|Claude|ChatGPT|MCP|AI|API|GIF)\b/g,
            ""
        );
    const english = words.filter(
        ([key, text]) =>
            !letters.test(text) &&
            /[A-Za-z]{3}/.test(bare(text)) &&
            // The web keeps these words of a status in English (MIP-2934).
            !(code === "ja" && key.includes("statusWords."))
    );
    expect(english.map(([key, text]) => `${key}: ${text}`)).toEqual([]);
});

test("an unsupported language falls back to English", () => {
    expect(pickMessages("de")).toBe(CATALOGS.en);
    expect(pickMessages(undefined)).toBe(CATALOGS.en);
    expect(pickMessages("ja")).toBe(CATALOGS.ja);
});

test("the app's language is the first of the device's that it has", () => {
    const of = (...codes: string[]) =>
        appLocale(codes.map((languageCode) => ({ languageCode })))?.languageCode;
    expect(of("de", "ar", "fr")).toBe("ar");
    expect(of("ja", "en")).toBe("ja");
    // None that the app has: the first, which reads as English.
    expect(of("de", "it")).toBe("de");
    expect(of()).toBeUndefined();
});

test("an Arabic line stays right to left when it starts with a name or has two in a row", () => {
    const lines = flat(CATALOGS.ar).map(([, text]) => text);
    expect(CATALOGS.ar.inbox.words.said.closed).toContain("{name}\u200F {place}");
    expect(CATALOGS.ar.inbox.words.aiApp.withApp).toBe("\u200F{app}\u200F {sentence}");
    expect(lines.filter((text) => /\} +\{/.test(text))).toEqual([]);
    const leftFirst = lines.filter(
        (text) => /\p{sc=Arabic}/u.test(text) && /^(\{|\p{sc=Latin})/u.test(text)
    );
    expect(leftFirst).toEqual([]);
    // Words of the person's own language are left as they are.
    expect(CATALOGS.en.inbox.words.said.closed).toBe("{name} closed {place}");
});
