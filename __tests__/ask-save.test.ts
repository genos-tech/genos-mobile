import type { Api } from "@shared/api";
import { answerTitle, noteBlocks, saveNote, taskText } from "@shared/ask-save";

const sources = [{ entity_type: "task", entity_id: "task:203", task_id: "203", project_id: "1" }];
const nameOf = () => "Task KSK-203";
const saved = {
    question: "What  is open?",
    answer: "## Open\n\n```\nabc\n```\n\n- **Print** the [tickets](task:203)\n  - on paper",
    sources,
};

test("a note keeps the shape of the answer, under the question it answers", () => {
    const blocks = noteBlocks(saved, {
        intro: (question) => `Genos answer to: ${question}`,
        nameOf,
        web: "https://genosai.dev",
    }) as Record<string, any>[];
    expect(blocks.map((one) => one.type)).toEqual([
        "paragraph",
        "heading",
        "codeBlock",
        "bulletListItem",
    ]);
    expect(blocks[0]!.content[0]).toMatchObject({
        text: "Genos answer to: What is open?",
        styles: { italic: true },
    });
    const bullet = blocks[3]!;
    expect(bullet.content[0]).toEqual({ type: "text", text: "Print", styles: { bold: true } });
    expect(bullet.content.at(-1)).toMatchObject({
        type: "link",
        href: "https://genosai.dev/workspace/tasks/project/1/task/203",
    });
    expect(bullet.children[0]).toMatchObject({ type: "bulletListItem" });
});

test("the title is the question, cut when it is long", () => {
    expect(answerTitle("  ", "Genos answer")).toBe("Genos answer");
    expect(answerTitle("a".repeat(100), "x")).toBe(`${"a".repeat(79)}…`);
});

test("a task takes the words, without the marks of Markdown", () => {
    const words = taskText(saved, { nameOf, fallback: "Genos answer" });
    expect(words.split("\n")[0]).toBe("What is open?");
    expect(words).toContain("- Print the tickets");
    expect(words).not.toMatch(/##|\*\*|```|task:203/);
});

test("a note is saved in My Notes", async () => {
    const post = jest.fn(async () => ({ noteId: 41 }));
    const who = { teamId: "team", userId: "me" };
    await expect(
        saveNote({ post } as unknown as Api, who, { key: "k", title: "T", body: [] })
    ).resolves.toBe("41");
    expect(post).toHaveBeenCalledWith("/api/v2/note/personal/", {
        correlation_id: "k",
        team_id: "team",
        user_id: "me",
        parent_note_id: null,
        folder_id: null,
        title: "T",
        body: [],
    });
});
