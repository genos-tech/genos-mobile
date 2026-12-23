/** @jest-environment node */
import { en } from "@/i18n/en";
import { compose, editable } from "@shared/compose";
import { insertMention, matchPeople, mentionQuery, splitMentions } from "@shared/mentions";

const ben = { userId: "1", name: "Ben Okafor" };
const benno = { userId: "2", name: "Ben" };
const misaki = { userId: "3", name: "佐藤 美咲" };
const nadia = { userId: "4", name: "نادية حداد" };
const people = [ben, benno, misaki, nadia];
const { refs } = en.chats.row;

test.each([
    ["hi @be", { from: 3, query: "be" }],
    ["@", { from: 0, query: "" }],
    ["@Ben Ok", { from: 0, query: "Ben Ok" }],
    ["こんにちは@佐", { from: 5, query: "佐" }],
    ["ben@example.com", null],
    ["@ later", null],
    ["@ben\nnext", null],
    ["no name", null],
])("what is typed after an @: %s", (text, found) => {
    expect(mentionQuery(text, text.length)).toEqual(found);
});

test("the cursor decides, not the end of the text", () => {
    const text = "@be and @cl";
    expect(mentionQuery(text, 3)).toEqual({ from: 0, query: "be" });
    expect(insertMention(text, 3, ben)).toEqual({ text: "@Ben Okafor and @cl", cursor: 12 });
});

test("people are found by any part of their name, the first part first", () => {
    const names = (query: string) => matchPeople(people, query).map((p) => p.name);
    expect(names("be")).toEqual(["Ben", "Ben Okafor"]);
    expect(names("oka")).toEqual(["Ben Okafor"]);
    expect(names("美")).toEqual(["佐藤 美咲"]);
    expect(names("ben o")).toEqual(["Ben Okafor"]);
    expect(names("x")).toEqual([]);
});

test("the longest name that is really there is meant", () => {
    expect(splitMentions("@Ben Okafor, @Ben and @Benedict", people)).toEqual([
        ben,
        ", ",
        benno,
        " and @Benedict",
    ]);
    expect(splitMentions("@佐藤 美咲さん", people)).toEqual([misaki, "さん"]);
    expect(splitMentions("a@Ben", people)).toEqual(["a@Ben"]);
    const other = { userId: "9", name: "Ben" };
    expect(splitMentions("@Ben", [other, ...people])).toEqual([other]);
});

test("a message with names comes back to the field as it was typed", () => {
    const typed = "@Ben Okafor see https://example.com/a\n\n@نادية حداد too";
    const { body } = compose(typed, people)!;
    expect(JSON.stringify(body)).toContain(
        '{"type":"mention","props":{"userId":"1","userName":"Ben Okafor"}}'
    );
    expect(editable(body, refs)).toEqual({ text: typed, people: [ben, nadia] });
    expect(compose(typed, editable(body, refs)!.people)!.body).toEqual(body);
});

test.each([
    ["a list", [{ type: "bulletListItem", content: "one" }]],
    [
        "bold",
        [{ type: "paragraph", content: [{ type: "text", text: "a", styles: { bold: true } }] }],
    ],
    [
        "a named link",
        [{ type: "paragraph", content: [{ type: "link", href: "https://a.b", content: "x" }] }],
    ],
    ["a picture", [{ type: "image", props: { url: "a" } }]],
    [
        "a group",
        [{ type: "paragraph", content: [{ type: "mentionGroup", props: { groupName: "All" } }] }],
    ],
    ["nothing", []],
])("what the field could not give back is not edited here: %s", (_, body) => {
    expect(editable(body, refs)).toBeNull();
});
