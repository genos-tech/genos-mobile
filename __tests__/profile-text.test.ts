import { readProfileText } from "@shared/profile-text";

const read = (source: string) =>
    readProfileText(source).map((block) =>
        block.kind === "text"
            ? [block.role, block.content.map(({ text }) => text).join("")]
            : [block.kind, ""]
    );

test("bold, italic, links and lists are read", () => {
    const [first] = readProfileText("**Founder** of *Genos*, [site](https://example.com)");
    expect(first).toMatchObject({
        role: "paragraph",
        content: [
            { text: "Founder", bold: true },
            { text: " of " },
            { text: "Genos", italic: true },
            { text: ", " },
            { text: "site", href: "https://example.com" },
        ],
    });
    expect(read("I do:\n\n- signs\n- screens\n\n1. first")).toEqual([
        ["paragraph", "I do:"],
        ["bullet", "signs"],
        ["bullet", "screens"],
        ["number", "first"],
    ]);
});

test("what is bigger than a line of text is plain text", () => {
    expect(
        read("# Big\n\n> said\n\n---\n\n```\ncode\n```\n\n| a | b |\n| - | - |\n| c | d |")
    ).toEqual([
        ["paragraph", "Big"],
        ["paragraph", "said"],
        ["paragraph", "code"],
        ["paragraph", "a b"],
        ["paragraph", "c d"],
    ]);
});

test("a picture is left out, and no address of it stays", () => {
    const blocks = readProfileText('Hi ![me](https://example.com/me_(1).png "x") there');
    expect(JSON.stringify(blocks)).not.toContain("example.com");
    expect(read("![only](https://example.com/a.png)")).toEqual([]);
    expect(readProfileText("[x](javascript:alert)")[0]).not.toHaveProperty("content.0.href");
});
