import type { Choice } from "@shared/naming";
import {
    appendRef,
    type AskRef,
    askTrigger,
    insertRef,
    messageRef,
    refOfChoice,
    refsIn,
    wireMentions,
    wireSkill,
} from "@shared/ask-refs";

const task: AskRef = { kind: "task", taskId: 12, label: "KSK-1" };
const person: AskRef = { kind: "user", userId: "u1", label: "Mika Sato" };
const skill: AskRef = { kind: "skill", skillId: "s-9", label: "catch-up" };

test.each([
    ["@mi", "@", 0, "mi"],
    ["ask #KS", "#", 4, "KS"],
    ["#", "#", 0, ""],
    ["/cat", "/", 0, "cat"],
    ["@ben #ti", "#", 5, "ti"],
    ["#plan for @mi", "@", 10, "mi"],
])("%j offers %j", (text, sign, from, query) => {
    expect(askTrigger(text, text.length)).toEqual({ sign, from, query });
});

test.each(["C#", "name@example.com", "# heading", "read /etc", "/catch-up now", "hello", ""])(
    "%j offers nothing",
    (text) => {
        expect(askTrigger(text, text.length)).toBeNull();
    }
);

test("a choice takes the place of what was typed, and appending keeps what was there", () => {
    expect(insertRef("about #ti please", 9, 6, task)).toEqual({
        text: "about #KSK-1 please",
        cursor: 13,
    });
    expect(appendRef("What about ", task)).toBe("What about #KSK-1 ");
    expect(appendRef("", task)).toBe("#KSK-1 ");
});

test("only what still stands in the question is sent", () => {
    const other: AskRef = { kind: "task", taskId: 99, label: "KSK-12" };
    expect(refsIn("is #KSK-12 late?", [task, other])).toEqual([other]);
    expect(refsIn("#KSK-1と@Mika Satoさん", [task, person])).toEqual([person, task]);
    expect(refsIn("nothing named", [task, person])).toEqual([]);
    // A skill is run from the start of a question only.
    expect(refsIn("run /catch-up", [skill])).toEqual([]);
});

test("what is sent is what the web sends", () => {
    const refs: AskRef[] = [
        person,
        task,
        { kind: "group", groupId: 3, label: "design" },
        { kind: "note", noteType: 2, noteId: 7, label: "Plan" },
        { kind: "chat", chatType: 2, chatId: "c-1", label: "Kiosk" },
        { kind: "project", projectId: 4, label: "Launch" },
        { kind: "message", messageId: "m-1", label: "Ben 9:05" },
        skill,
    ];
    expect(wireMentions(refs)).toEqual([
        { type: "user", user_id: "u1", label: "Mika Sato" },
        { type: "task", task_id: 12, label: "KSK-1" },
        { type: "group", group_id: 3, label: "design" },
        { type: "note", note_type: 2, note_id: 7, label: "Plan" },
        { type: "chat", chat_type: 2, chat_id: "c-1", label: "Kiosk" },
        { type: "project", project_id: 4, label: "Launch" },
        { type: "message", message_id: "m-1", label: "Ben 9:05" },
    ]);
});

test("a skill that was chosen goes by its id, a typed name only as a name", () => {
    expect(wireSkill("/catch-up today", [skill])).toEqual({ id: "s-9" });
    expect(wireSkill("/catch-up today", [])).toEqual({ name: "catch-up", optional: true });
    expect(wireSkill("/tmp/file is full", [])).toBeUndefined();
    expect(wireSkill("what about /catch-up", [])).toBeUndefined();
});

test("a choice from the list becomes what the server is told", () => {
    const pick = (choice: unknown) => refOfChoice(choice as Choice);
    expect(pick({ kind: "person", person: { userId: "u1", name: "Mika" } })).toEqual({
        kind: "user",
        userId: "u1",
        label: "Mika",
    });
    const reference = (kind: string, props: object) => ({ kind, title: "Plan", part: { props } });
    expect(pick(reference("task", { taskId: "12", displayId: "KSK-1" }))).toEqual(task);
    expect(pick(reference("note", { noteKind: "chat", noteId: "7" }))).toMatchObject({
        noteType: 3,
        noteId: 7,
    });
    expect(pick(reference("chat", { chatId: "c-1" }))).toMatchObject({ chatType: 2 });
    expect(pick(reference("project", { projectId: "4" }))).toMatchObject({ projectId: 4 });
    expect(pick(reference("note", { noteKind: "other", noteId: "7" }))).toBeNull();
});

test("two messages of one writer in one minute are told apart", () => {
    const first = messageRef("m-1", "Ben", "9:05", []);
    expect(first.label).toBe("Ben 9:05");
    expect(messageRef("m-2", "Ben", "9:05", [first]).label).toBe("Ben 9:05 (2)");
    expect(messageRef("m-1", "Ben", "9:05", [first]).label).toBe("Ben 9:05");
});

test("a picked name is finished: its list does not open again", () => {
    expect(askTrigger("#KSK-1 ", 7, [task])).toBeNull();
    expect(askTrigger("is #KSK-1 late", 14, [task])).toBeNull();
    // Still inside it, the list is there.
    expect(askTrigger("#KSK-1 ", 4, [task])).toMatchObject({ sign: "#", query: "KSK" });
    expect(askTrigger("#KSK-1 and #", 12, [task])).toMatchObject({ sign: "#", query: "" });
    expect(askTrigger("@Mika Sato ", 11, [person])).toBeNull();
});
