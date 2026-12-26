import { notesOf, plainNotes } from "@shared/todo-notes";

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
