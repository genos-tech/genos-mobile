import { en } from "@/i18n/en";
import { contentText, plainText, previewOf, readBody } from "@shared/body";
import { compose } from "@shared/compose";
import { noticeOf } from "@shared/notice";
import { openable } from "@shared/safe-link";

const { refs, media } = en.chats.row;
const read = (...blocks: unknown[]) => readBody(blocks, refs);
const text = (value: string, styles = {}) => ({ type: "text", text: value, styles });
const block = (type: string, content: unknown = [], more = {}) => ({ type, content, ...more });

test("every kind of block the web editor has can be read", () => {
    const blocks = read(
        block("heading", [text("Title")], { props: { level: 2 } }),
        block("paragraph", [text("plain "), text("strong", { bold: true, italic: true })]),
        block("bulletListItem", [text("one")], { children: [block("numberedListItem", "in")] }),
        block("numberedListItem", [text("first")], { props: { start: 3 } }),
        block("numberedListItem", [text("second")]),
        block("checkListItem", [text("done")], { props: { checked: true } }),
        block("quote", [text("said")]),
        block("alert", [text("careful")], { props: { type: "warning" } }),
        block("codeBlock", [text("a = 1\n  b")]),
        block("mathBlock", "x^2"),
        block("diagram", "graph TD"),
        block("divider"),
        block("image", undefined, { props: { url: "https://x.test/a%20b.png", caption: "Now" } }),
        block("file", undefined, { props: { url: "https://x.test/1", name: "plan.pdf" } }),
        {
            type: "table",
            content: {
                type: "tableContent",
                headerRows: 1,
                rows: [
                    { cells: [[text("A")], { type: "tableCell", content: [text("B")] }] },
                    { cells: ["1", []] },
                ],
            },
        },
        block("somethingNew", [text("still here")])
    );
    expect(blocks.map((b) => (b.kind === "text" ? b.role : b.kind))).toEqual([
        "heading",
        "paragraph",
        "bullet",
        "number",
        "number",
        "number",
        "check",
        "quote",
        "alert",
        "code",
        "code",
        "code",
        "divider",
        "media",
        "media",
        "table",
        "paragraph",
    ]);
    expect(blocks[1]).toMatchObject({
        content: [{ text: "plain " }, { text: "strong", bold: true, italic: true }],
    });
    expect(blocks[3]).toMatchObject({ depth: 1, number: 1 });
    expect(blocks[5]).toMatchObject({ depth: 0, number: 4 });
    expect(blocks[13]).toMatchObject({ media: "image", name: "a b.png" });
    expect(plainText(blocks, media)).toBe(
        [
            "Title",
            "plain strong",
            "• one",
            "  1. in",
            "3. first",
            "4. second",
            "☑ done",
            "said",
            "careful",
            "a = 1\n  b",
            "x^2",
            "graph TD",
            "",
            "Photo a b.png Now",
            "File plan.pdf",
            "A\tB\n1\t",
            "still here",
        ].join("\n")
    );
});

test("references lead to their screens, and only with real ids", () => {
    const ref = (type: string, props: object) => {
        const [first] = read(block("paragraph", [{ type, props }]));
        return first?.kind === "text" ? first.content[0] : undefined;
    };
    expect(ref("hashTask", { taskId: 7, displayId: "KSK-7", title: "Print" })).toEqual({
        text: "#KSK-7 · Print",
        link: { screen: "task", id: "7" },
    });
    expect(ref("hashNote", { noteId: "9", noteKind: "task", title: "Spec" })).toEqual({
        text: "#Spec",
        link: { screen: "note", id: "9", kind: "task" },
    });
    expect(ref("hashChat", { chatId: "../account", chatName: "x" })).toEqual({ text: "#x" });
    expect(ref("hashProject", { projectId: 1, projectName: "Kiosk" })).toEqual({
        text: "#Kiosk",
        link: { screen: "project", id: "1" },
    });
    expect(ref("mention", { userId: "me", userName: "Mika" })).toEqual({
        text: "@Mika",
        mention: { userId: "me" },
        link: { screen: "person", id: "me", name: "Mika" },
    });
    expect(ref("mentionGroup", { groupId: "7", groupName: "design" })?.link).toEqual({
        screen: "group",
        id: "7",
        name: "design",
    });
    // What the editor writes when it does not know who it is.
    expect(ref("mention", { userId: "N/A", userName: "Mika" })?.link).toBeUndefined();
    expect(ref("mentionGroup", { groupId: "0", groupName: "x" })?.link).toBeUndefined();
});

test("a link keeps its address on every part, and one without words shows it", () => {
    const [first] = read(
        block("paragraph", [
            {
                type: "link",
                href: "https://x.test",
                content: [text("a"), text("b", { bold: true })],
            },
            { type: "link", href: "https://y.test", content: [] },
        ])
    );
    expect(first).toMatchObject({
        content: [
            { text: "a", href: "https://x.test" },
            { text: "b", bold: true, href: "https://x.test" },
            { text: "https://y.test", href: "https://y.test" },
        ],
    });
});

test("the empty line at the end is left out, one in the middle stays", () => {
    const blank = block("paragraph");
    expect(
        read(block("paragraph", [text("a")]), blank, block("paragraph", "b"), blank)
    ).toHaveLength(3);
    expect(read(blank)).toEqual([]);
});

test("a body that is not what it should be never throws", () => {
    for (const body of [null, "x", 5, {}, [null, 1, "x"], [{ type: "table", content: "x" }]]) {
        expect(() => readBody(body, refs)).not.toThrow();
    }
    const odd = { type: "table", content: { rows: [null, { cells: 5 }, { cells: [null, 7] }] } };
    expect(() => read(odd, { type: "__proto__", props: null, children: "x" })).not.toThrow();
});

test("a body nested without end is read to a depth, and never throws", () => {
    let block: unknown = { type: "paragraph", content: "x" };
    let run: unknown = { type: "text", text: "x" };
    for (let i = 0; i < 20_000; i += 1) {
        block = { type: "bulletListItem", content: "x", children: [block] };
        run = { type: "link", href: "https://x.test", content: [run] };
    }
    const body = [block, { type: "paragraph", content: [run] }];
    expect(readBody(body, refs).length).toBeGreaterThan(20);
    expect(previewOf(body, refs).lines).toEqual(["x", "x"]);
    expect(contentText([run], refs)).toBe("https://x.test");
});

test.each([
    ["https://example.com/a?b=c#d", { url: "https://example.com/a?b=c#d" }],
    ["http://example.com", { url: "http://example.com" }],
    ["mailto:ben@example.com", { url: "mailto:ben@example.com" }],
    ["https://genosai.dev/workspace/tasks/task/57", { app: { screen: "task", id: "57" } }],
    ["https://genosai.dev/pricing", { url: "https://genosai.dev/pricing" }],
    ["javascript:alert(1)", null],
    [" JaVa\tScript:alert(1)", null],
    ["https://exa\nmple.com", null],
    ["https://example.com\\@other.test", null],
    ["https://genosai.dev@other.test/", null],
    ["https://user:pass@other.test/", null],
    ["file:///etc/passwd", null],
    ["tel:112", null],
    ["sms:112", null],
    ["genos://account", null],
    ["data:text/html,x", null],
    ["mailto:ben@example.com?body=x", null],
    ["example.com", null],
    ["https://", null],
    ["", null],
])("a tapped link %j opens %j", (href, expected) => {
    expect(openable(href)).toEqual(expected);
});

test("typed text becomes paragraphs with links, and reads back the same", () => {
    const typed =
        "\n  Look: https://x.test/a_(b), then\n\n(https://y.test/c). 日本語https://z.test/d。\n";
    const made = compose(typed)!;
    expect(made.bodyText).toBe("Look: https://x.test/a_(b), then");
    const blocks = readBody(made.body, refs);
    expect(plainText(blocks, media)).toBe(typed.replace(/^\n/, "").trimEnd());
    const links = blocks.flatMap((b) => (b.kind === "text" ? b.content : []));
    expect(links.map((run) => run.href).filter(Boolean)).toEqual([
        "https://x.test/a_(b)",
        "https://y.test/c",
        "https://z.test/d",
    ]);
    expect(compose(" \n\t ")).toBeNull();
    expect(compose("https:// and more")?.body).toHaveLength(1);
});

test("a line written by Genos is told in the reader's words, a person's own is not", () => {
    const words = en.chats.row.notices;
    const moved = { systemNotice: "task_moved_by_rule", ruleName: "Triage", movedTaskId: 4 };
    expect(noticeOf({ sender: null, metadata: moved }, words)).toEqual({
        text: "Rule “Triage” moved a task to another project.",
        taskId: "4",
    });
    expect(noticeOf({ metadata: { ...moved, movedMilestone: true } }, words)?.text).toContain(
        "a milestone"
    );
    const closed = { systemNotice: "task_closed", closedTaskDisplayId: "KSK-4" };
    expect(noticeOf({ sender: null, metadata: closed }, words)?.text).toBe(
        "Task KSK-4 is now closed."
    );
    expect(noticeOf({ sender: { userId: "ben" }, metadata: moved }, words)).toBeNull();
    expect(noticeOf({ sender: null, metadata: { systemNotice: "new_kind" } }, words)).toBeNull();
    expect(noticeOf({ sender: null }, words)).toBeNull();
});

test("an address ends where Japanese goes on without a space", () => {
    const links = (typed: string) =>
        (compose(typed)!.body as { content: { href?: string }[] }[])[0]!.content.flatMap(
            (part) => part.href ?? []
        );
    expect(links("https://example.com/aを見てください")).toEqual(["https://example.com/a"]);
    expect(links("https://a.example、https://b.example")).toEqual([
        "https://a.example",
        "https://b.example",
    ]);
});

test("a personal note opens, whatever the web called the place it was found in", () => {
    for (const noteKind of ["my", "shared", "team"]) {
        const props = { noteId: "9", noteKind, title: "Ideas" };
        const [block] = readBody(
            [{ type: "paragraph", content: [{ type: "hashNote", props }] }],
            refs
        );
        expect(block).toMatchObject({
            content: [{ link: { screen: "note", id: "9", kind: "personal" } }],
        });
    }
});
