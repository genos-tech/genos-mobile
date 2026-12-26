import { bodyOf } from "@shared/capture-server";
import { notesOf, plainNotes, sourceOf } from "@shared/todo-notes";

test("lines go there and back, and nothing at all is null", () => {
    expect(plainNotes(notesOf("One\n\nTwo\n"))).toBe("One\n\nTwo");
    expect(notesOf(" \n")).toBeNull();
    expect(plainNotes(null)).toBe("");
});

test("what the web's editor writes for plain lines can be typed", () => {
    expect(
        plainNotes([
            {
                id: "a",
                type: "paragraph",
                props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
                content: [
                    { type: "text", text: "One ", styles: {} },
                    { type: "text", text: "line", styles: { bold: false } },
                ],
                children: [],
            },
            { id: "b", type: "paragraph", props: {}, content: [], children: [] },
        ])
    ).toBe("One line");
});

test.each([
    [{ type: "bulletListItem", content: [] }],
    [{ type: "paragraph", content: [{ type: "text", text: "a", styles: { bold: true } }] }],
    [{ type: "paragraph", content: [{ type: "link", href: "https://a.example", content: [] }] }],
    [{ type: "paragraph", props: { textColor: "red" }, content: [] }],
    [{ type: "paragraph", content: [], children: [{ type: "paragraph" }] }],
    [{ type: "table", content: {} }],
    [null],
])("anything with a format cannot: %j", (block) => {
    expect(plainNotes([block])).toBeNull();
});

describe("what a to-do was made from", () => {
    const href = "https://genosai.dev/workspace/chat/dm/c1/message/9";
    const made = (over: string) =>
        bodyOf({ text: "Title", source: { href: over, from: "From DM" } })!;

    test("is found as the web and the phone write it, and the other notes stay plain", () => {
        const notes = [...notesOf("A4\n120 g")!, ...made(href)];
        const source = sourceOf(notes)!;
        expect(source).toMatchObject({
            from: "From DM",
            link: { screen: "chat", id: "c1", messageId: "9" },
        });
        expect(plainNotes(source.rest)).toBe("A4\n120 g");
        expect(plainNotes(notes)).toBeNull();
    });

    test("is not any other link, nor one with other words than its address", () => {
        expect(sourceOf(null)).toBeNull();
        expect(sourceOf(notesOf(`From DM: ${href}`))).toBeNull();
        expect(sourceOf(made("https://example.com/workspace/chat/dm/c1"))).toBeNull();
        expect(sourceOf(made("https://genosai.dev/workspace/inbox"))).toBeNull();
        const [block] = made(href) as { content: { content?: unknown }[] }[];
        block!.content[1]!.content = [{ type: "text", text: "here" }];
        expect(sourceOf([block])).toBeNull();
    });

    test("is not a line that somebody typed, one with lines under it, or another kind of link", () => {
        const [line] = made(href) as { content: { styles?: unknown }[]; children?: unknown }[];
        expect(sourceOf([{ ...line, children: notesOf("Bring the plan") }])).toBeNull();
        const typed = {
            ...line!,
            content: [{ ...line!.content[0], styles: {} }, line!.content[1]],
        };
        expect(sourceOf([typed])).toBeNull();
        expect(sourceOf(made("https://genosai.dev/workspace/notes/my/5"))).toBeNull();
        expect(sourceOf(made("https://genosai.dev/workspace/todo/2026-12-26/item/5"))).toBeNull();
        expect(
            sourceOf(made("https://genosai.dev/workspace/tasks/project/1/task/5"))
        ).toMatchObject({
            link: { screen: "task", id: "5" },
        });
    });
});
