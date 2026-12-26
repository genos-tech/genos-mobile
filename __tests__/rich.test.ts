import { compose, draftHtml, editable, joinDrafts } from "@shared/compose";
import {
    draftOf,
    draftPlain,
    htmlToBlocks,
    RICH,
    sameBody,
    mentionHtml,
    withEmojiNames,
    withEmojiPictures,
    withColorNames,
    withColorValues,
} from "@shared/rich";

const refs = { note: "note", chat: "chat", project: "project" };
const ben = { userId: "1", name: "Ben Okafor" };

const text = (words: string, styles = {}) => ({ type: "text", text: words, styles });
const block = (type: string, content: unknown[], props = {}) => ({
    type,
    props,
    content,
    children: [],
});
const html = (...lines: string[]) => ["<html>", ...lines, "</html>"].join("\n");

/** What the web editor writes, with every kind of thing the field holds. */
const WEB = [
    block("heading", [text("Plan")], { level: 2 }),
    block("paragraph", [
        text("A "),
        text("bold", { bold: true }),
        text(" and "),
        text("both", { italic: true, underline: true }),
        text(" "),
        text("gone", { strike: true }),
        text(" "),
        text("x = 1 < 2 & 3", { code: true }),
        text(" "),
        text("red", { textColor: "red", backgroundColor: "yellow" }),
    ]),
    block("paragraph", []),
    block("bulletListItem", [text("one")]),
    block("bulletListItem", [
        { type: "link", href: "https://a.b/?x=1&y=2", content: [text("two")] },
    ]),
    block("numberedListItem", [text("first")]),
    block("checkListItem", [text("done")], { checked: true }),
    block("checkListItem", [text("not yet")], { checked: false }),
    block("quote", [text("said\nand said again")]),
    block("codeBlock", [text("const a = 1;\n\n  return a;")], { language: "text" }),
    block("paragraph", [
        { type: "mention", props: { userId: "1", userName: "Ben Okafor" } },
        text(" "),
        { type: "mentionGroup", props: { groupId: "g1", groupName: "Design" } },
        text(" "),
        {
            type: "hashTask",
            props: {
                projectId: "1",
                taskId: "5",
                displayId: "PRJ-5",
                title: 'The "big" one',
                labelMode: "",
            },
        },
        text(" "),
        { type: "customEmoji", props: { name: "party", url: "https://a.b/p.png" } },
    ]),
];

test("a body goes into the field and comes back the same", () => {
    const content = editable(WEB, refs)!;
    expect(content.text.startsWith(RICH)).toBe(true);
    const back = compose(content.text)!.body;
    expect(sameBody(back, WEB)).toBe(true);
});

test("the field is given the tags it writes itself", () => {
    const body = [
        block("bulletListItem", [text("a")]),
        block("bulletListItem", [text("b")]),
        block("checkListItem", [text("c")], { checked: true }),
        block("quote", [text("d\ne")]),
        block("paragraph", []),
        block("paragraph", [text("f")]),
    ];
    expect(editable(body, refs)!.text).toBe(
        RICH +
            html(
                "<ul>",
                "<li>a</li>",
                "<li>b</li>",
                "</ul>",
                '<ul data-type="checkbox">',
                "<li checked>c</li>",
                "</ul>",
                "<blockquote>",
                "<p>d</p>",
                "<p>e</p>",
                "</blockquote>",
                "<br>",
                "<p>f</p>"
            )
    );
});

test("what the field writes is read with its entities and its empty lines", () => {
    const blocks = htmlToBlocks(
        html(
            "<p>a &lt;b&gt; &amp;amp; c&nbsp;d &#x1F600;</p>",
            "<br>",
            "<codeblock>",
            "<p>x</p>",
            "<br>",
            "<p>  y</p>",
            "</codeblock>",
            "<ul>",
            "<li></li>",
            "</ul>"
        )
    );
    expect(blocks.map(({ type, content }) => [type, content])).toEqual([
        ["paragraph", [text("a <b> &amp; c\u00a0d 😀")]],
        ["paragraph", []],
        ["codeBlock", [text("x\n\n  y")]],
        ["bulletListItem", []],
    ]);
});

test("what is sent names people and links addresses, but not inside code", () => {
    const typed =
        RICH +
        html(
            "<p><b>@Ben Okafor</b> see https://example.com/a.</p>",
            "<p><code>@Ben Okafor https://example.com</code></p>"
        );
    const made = compose(typed, [ben])!;
    expect(made.body).toEqual([
        block("paragraph", [
            { type: "mention", props: { userId: "1", userName: "Ben Okafor" } },
            text(" see ", {}),
            {
                type: "link",
                href: "https://example.com/a",
                content: [text("https://example.com/a")],
            },
            text("."),
        ]),
        block("paragraph", [text("@Ben Okafor https://example.com", { code: true })]),
    ]);
    expect(made.bodyText).toBe("@Ben Okafor see https://example.com/a.");
});

test("empty lines around a message are not sent, and only empty marks are nothing", () => {
    expect(compose(RICH + html("<br>", "<p><b>x</b></p>", "<br>"))!.body).toHaveLength(1);
    expect(compose(RICH + html("<ul>", "<li></li>", "</ul>"))).toBeNull();
    expect(compose(RICH + html("<p>  </p>"))).toBeNull();
});

test("a kept text is plain words where that is all it is", () => {
    expect(draftOf(html("<p>Hi</p>", "<br>", "<p>a &lt; b</p>"))).toBe("Hi\n\na < b");
    expect(draftOf("")).toBe("");
    const bold = html("<p><b>Hi</b></p>", "<ul>", "<li>there</li>", "</ul>");
    expect(draftOf(bold)).toBe(RICH + bold);
    expect(draftPlain(RICH + bold)).toBe("Hi\nthere");
    expect(draftPlain("Hi")).toBe("Hi");
    // An empty line stays one.
    expect(draftPlain(`${RICH}<html>\n<p><b>a</b></p>\n<br>\n<p>b &lt;c&gt;</p>\n</html>`)).toBe(
        "a\n\nb <c>"
    );
});

test("a plain kept text goes into the field with its people and team emoji", () => {
    const into = draftHtml(
        "@Ben Okafor :party:",
        [ben],
        [{ name: "party", url: "https://a.b/p.png" }],
        refs
    );
    expect(into).toContain(
        'kind="mention" userId="1" userName="Ben Okafor">@Ben Okafor</mention>'
    );
    expect(into).toContain('kind="customEmoji" name="party"');
});

test("what could not be sent goes before what was written since", () => {
    expect(joinDrafts("a", "b", refs)).toBe("a\nb");
    expect(joinDrafts("a", "", refs)).toBe("a");
    const joined = joinDrafts(RICH + html("<p><b>a</b></p>"), "b", refs);
    expect(joined).toBe(RICH + html("<p><b>a</b></p>", "<p>b</p>"));
});

test("colors are kept by name and drawn by value", () => {
    const light = { red: "#e03e3e" };
    const dark = { red: "#ff6b6b" };
    const grounds = { yellow: "#fbf3db" };
    const drawn = '<span style="color: #FF6B6B; background-color: #FBF3DB;">a</span>';
    const named = withColorNames(drawn, [light, dark], [grounds]);
    expect(named).toBe('<span style="color: red; background-color: yellow;">a</span>');
    expect(withColorValues(named, light, grounds)).toBe(
        '<span style="color: #e03e3e; background-color: #fbf3db;">a</span>'
    );
    // Pasted from somewhere else: a color the web has no name for is left out.
    expect(withColorNames('<span style="color: #123456;">a</span>', [light], [grounds])).toBe(
        '<span style="">a</span>'
    );
});

test("a team emoji is a picture in the field where the phone holds one, and a name outside it", () => {
    const party = { type: "customEmoji" as const, props: { name: "party", url: "/a&b.png" } };
    const other = { type: "customEmoji" as const, props: { name: "away", url: "/away.png" } };
    const kept = html(
        `<p>a ${mentionHtml(party, refs)} ${mentionHtml(other, refs)} ${mentionHtml(party, refs)}</p>`
    );
    const stands = new Map<string, string>();
    const on = (url: string) => (url === "/a&b.png" ? "file:///small/a&b.webp" : null);
    const drawn = withEmojiPictures(kept, on, 20, stands);
    const picture = '<img src="file:///small/a&amp;b.webp" width="20" height="20" />';
    expect(drawn.split(picture)).toHaveLength(3);
    expect(drawn).toContain(mentionHtml(other, refs));
    expect(withEmojiNames(drawn, stands)).toBe(kept);
    // As the field writes it, and a picture it was not given.
    expect(withEmojiNames('<img src="file:///small/a&amp;b.webp">', stands)).toBe(
        mentionHtml(party, refs)
    );
    expect(withEmojiNames('<img src="file:///else.png" />', stands)).toBe(
        '<img src="file:///else.png" />'
    );
});
