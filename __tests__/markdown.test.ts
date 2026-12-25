import { plainText } from "@shared/body";
import { readInline, readMarkdown } from "@shared/markdown";

const words = { image: "", gif: "", video: "", audio: "", file: "", table: "", diagram: "" };
/** One line for each block: its kind, how deep it is, and its text. */
const shape = (text: string, growing = false) =>
    readMarkdown(text, { growing }).map((block) =>
        [block.kind === "text" ? block.role : block.kind, block.depth, plainText([block], words)]
            .join(" ")
            .replace(/ {2,}/g, " ")
    );

test("the blocks of an answer", () => {
    expect(
        shape(
            [
                "# Title #",
                "Two lines",
                "of one paragraph.",
                "",
                "1. first",
                "1. second",
                "   - inside",
                "   goes on",
                "1. third",
                "",
                "- [x] done",
                "- [ ] open",
                "> said",
                "> so",
                "---",
                "```ts",
                "const a = 1;",
                "",
                "```",
                "| A | B |",
                "|---|:-:|",
                "| 1 | a \\| b |",
                "After",
            ].join("\n")
        )
    ).toEqual([
        "heading 0 Title",
        "paragraph 0 Two lines of one paragraph.",
        "number 0 1. first",
        "number 0 2. second",
        "bullet 1 • inside goes on",
        "number 0 3. third",
        "check 0 ☑ done",
        "check 0 ☐ open",
        "quote 0 said so",
        "divider 0 ",
        "code 0 const a = 1;\n",
        "table 0 A\tB\n1\ta | b",
        "paragraph 0 After",
    ]);
});

test("a list goes on after a break with its own number, and text under an item stays there", () => {
    expect(shape("1. a\n\n   more\n\n2. b\n\nText\n\n7. c")).toEqual([
        "number 0 1. a",
        "paragraph 1 more",
        "number 0 2. b",
        "paragraph 0 Text",
        "number 0 7. c",
    ]);
});

test("a break at the end of a line is kept", () => {
    expect(shape("one  \ntwo\\\nthree<br>four")).toEqual(["paragraph 0 one\ntwo\nthree\nfour"]);
});

test.each([
    [
        "**bold** and *it*",
        [{ text: "bold", bold: true }, { text: " and " }, { text: "it", italic: true }],
    ],
    ["***both***", [{ text: "both", bold: true, italic: true }]],
    ["**太字**です", [{ text: "太字", bold: true }, { text: "です" }]],
    ["~~old~~", [{ text: "old", strike: true }]],
    ["snake_case_name and 2 * 3 * 4", [{ text: "snake_case_name and 2 * 3 * 4" }]],
    ["`a*b*`", [{ text: "a*b*", code: true }]],
    ["\\*not\\* **open", [{ text: "*not* **open" }]],
    [
        "**a `b` c**",
        [
            { text: "a ", bold: true },
            { text: "b", bold: true, code: true },
            { text: " c", bold: true },
        ],
    ],
])("the styles of %s", (text, expected) => expect(readInline(text)).toEqual(expected));

test("a table and code directly under other text, also under an item", () => {
    expect(shape("Tasks:\n| A | B |\n|---|---|\n| 1 | 2 |")).toEqual([
        "paragraph 0 Tasks:",
        "table 0 A\tB\n1\t2",
    ]);
    expect(shape("a | b\n---")).toEqual(["paragraph 0 a | b", "divider 0 "]);
    expect(readMarkdown("1. Run:\n   ```bash\n   npm ci\n     x\n   ```")[1]).toMatchObject({
        code: "npm ci\n  x",
    });
});

test("only a line of nothing but a fence begins or ends code", () => {
    expect(shape("```npm test``` runs it.\n\nThen go on.")).toEqual([
        "paragraph 0 npm test runs it.",
        "paragraph 0 Then go on.",
    ]);
    expect(shape("````\n```python\nx\n```\n````\nafter")).toEqual([
        "code 0 ```python\nx\n```",
        "paragraph 0 after",
    ]);
    expect(shape("```npm test``` runs **i", true)).toEqual(["paragraph 0 npm test runs i"]);
});

test("a heading keeps a sign that belongs to its last word", () => {
    expect(shape("## Examples in C#\n# F# ##\n# #")).toEqual([
        "heading 0 Examples in C#",
        "heading 0 F#",
        "heading 0 ",
    ]);
});

test("a quote keeps its parts and its items apart", () => {
    expect(shape("> - a\n> - b\n>\n> next\n> line")).toEqual([
        "quote 0 • a\n• b",
        "quote 0 next line",
    ]);
});

test("an address in Japanese text, and one that ends in a bracket", () => {
    const hrefs = (text: string) => readInline(text).flatMap(({ href }) => href ?? []);
    expect(hrefs("詳細はhttps://a.dev/x を見る")).toEqual(["https://a.dev/x"]);
    expect(hrefs("See https://a.dev/P_(genus)")).toEqual(["https://a.dev/P_(genus)"]);
    expect(hrefs("(see https://a.dev/P_(genus)).")).toEqual(["https://a.dev/P_(genus)"]);
    expect(hrefs("(see https://a.dev/p)")).toEqual(["https://a.dev/p"]);
    expect(hrefs("[a [b] c](https://a.dev)")).toEqual(Array(1).fill("https://a.dev"));
    expect(shape("See [Fix [mobile] bu", true)).toEqual(["paragraph 0 See"]);
    expect(shape("See [Fix [mob", true)).toEqual(["paragraph 0 See"]);
});

test("only a web or mail address, or one the caller knows, becomes a link", () => {
    const link = (href: string) =>
        href === "genos-source:task:1" ? { link: { screen: "task" as const, id: "1" } } : null;
    expect(
        readInline(
            '[docs](https://a.dev/x_(y) "T"), [t](genos-source:task:1) [no](javascript:alert) https://b.dev/a_b.',
            { link }
        )
    ).toEqual([
        { text: "docs", href: "https://a.dev/x_(y)" },
        { text: ", " },
        { text: "t", link: { screen: "task", id: "1" } },
        { text: " " },
        { text: "no" },
        { text: " " },
        { text: "https://b.dev/a_b", href: "https://b.dev/a_b" },
        { text: "." },
    ]);
});

test("while it arrives, nothing half written is shown", () => {
    expect(shape("See [the pla", true)).toEqual(["paragraph 0 See"]);
    expect(shape("See [the plan](genos-sour", true)).toEqual(["paragraph 0 See"]);
    expect(readMarkdown("This is **impor", { growing: true })).toMatchObject([
        { content: [{ text: "This is " }, { text: "impor", bold: true }] },
    ]);
    expect(shape("This is **", true)).toEqual(["paragraph 0 This is"]);
    expect(shape("```\nlet a = [1", true)).toEqual(["code 0 let a = [1"]);
});

test("a made-up text does not take long", () => {
    const started = Date.now();
    for (const piece of ["**a ", "*a ", "_a ", "[", "[a](", "`", "| ", "> ", "- "]) {
        readMarkdown(piece.repeat(10_000), { growing: true });
    }
    readMarkdown(`# a${" ".repeat(20_000)}b`);
    readMarkdown(`See https://a.dev/${")".repeat(20_000)}`);
    expect(Date.now() - started).toBeLessThan(5_000);
});
