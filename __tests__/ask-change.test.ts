import { addressesOf, type Change, changeOf, subjectSource } from "@shared/ask-change";
import { asCard } from "@shared/ask-events";

const change = (tool_name: string, args: object, more: object = {}): Change | null =>
    changeOf(asCard({ tool_name, arguments: args, approval_token: "t", run_id: "r", ...more })!);
const ID = "0b0b0b0b-1111-4222-8333-444455556666";
const task = { title: "Print tickets", project_id: "Kiosk launch" };

test("a new task: everything it gets, in one order", () => {
    const all = {
        priority: "High",
        tags: ["Print", "Paper"],
        due_date: "2027-01-01T00:00:00Z",
        assignee_id: "ada",
        collaborators: ["ben", "mika"],
        effort_level: "Low",
        content_text: "On **thick** paper",
        parent_task_id: null,
        ...task,
    };
    expect(change("create_task", all)).toEqual({
        kind: "createTask",
        subject: "Print tickets",
        rows: [
            { field: "project", value: "Kiosk launch" },
            { field: "assignee", value: "ada" },
            { field: "due", value: "2027-01-01" },
            { field: "priority", value: "High" },
            { field: "effort", value: "Low" },
            { field: "tags", value: "Print, Paper" },
            { field: "collaborators", value: "ben, mika" },
        ],
        body: { text: "On **thick** paper", as: "new" },
        final: false,
    });
});

test("a changed task: what is there now, what is taken away, and what becomes of the text", () => {
    const changed = {
        task_id: "KSK-203",
        title: "Print 300",
        status: "Blocked",
        reason: "No paper",
        start_date: "",
        collaborators: ["ben"],
        due_date: "2027-01-02",
        current: { start_date: "2026-12-01", collaborators: ["ada", "ben"] },
        body_append: "Asked again.",
        base_body_hash: "abc",
    };
    expect(change("update_task", changed, { undoable: false })).toEqual({
        kind: "updateTask",
        subject: "KSK-203",
        rows: [
            { field: "title", value: "Print 300" },
            { field: "status", value: "Blocked" },
            { field: "reason", value: "No paper" },
            { field: "due", value: "2027-01-02" },
            { field: "start", value: "", before: "2026-12-01" },
            { field: "collaborators", value: "ben", before: "ada, ben" },
        ],
        body: { text: "Asked again.", as: "end" },
        final: true,
    });
    const cleared = change("update_task", { task_id: "KSK-203", content_text: "" });
    expect(cleared?.body).toEqual({ text: "", as: "removed" });
});

test("a comment, and a note with its place", () => {
    expect(change("add_comment", { task_id: "KSK-203", body_text: "Late" })).toMatchObject({
        kind: "comment",
        subject: "KSK-203",
        body: { text: "Late" },
    });
    const note = { title: "Plan", note_type: "chat", chat_id: ID, chat_name: "Kiosk launch" };
    expect(change("create_note", note)?.rows).toEqual([
        { field: "place", value: "chat" },
        { field: "chat", value: "Kiosk launch" },
    ]);
});

test.each<[string, string, object, object?]>([
    ["a tool this app does not know", "update_tasks_bulk", { updates: [] }],
    ["an argument it does not know", "create_task", { ...task, links: [{ url: "https://a" }] }],
    ["custom fields", "create_task", { ...task, custom_fields: [{ name: "Size" }] }],
    ["a project without a name", "create_task", { ...task, project_id: 12 }],
    ["an id for a name", "create_task", { ...task, assignee_id: ID }],
    ["an id without its lines", "create_task", { ...task, assignee_id: ID.replaceAll("-", "") }],
    ["an id as an urn", "create_task", { ...task, assignee_id: `urn:uuid:${ID}` }],
    ["an id among names", "create_task", { ...task, collaborators: ["ben", ID] }],
    ["a parent by its number", "create_task", { ...task, parent_task_id: "12" }],
    ["a date in words", "create_task", { ...task, due_date: "Friday" }],
    ["a day that is none", "create_task", { ...task, due_date: "2027-02-31" }],
    ["a long text", "create_task", { ...task, content_text: "a".repeat(1501) }],
    ["no title", "create_task", { project_id: "Kiosk launch" }],
    ["a move to another project", "update_task", { task_id: "KSK-1", project_id: "Other" }],
    ["a move to another parent", "update_task", { task_id: "KSK-1", parent_task_id: "" }],
    ["a move to another milestone", "update_task", { task_id: "KSK-1", milestone_id: "Demo" }],
    ["tags that replace others", "update_task", { task_id: "KSK-1", tags: ["Paper"] }],
    [
        "people that replace others nobody named",
        "update_task",
        { task_id: "KSK-1", collaborators: ["ben"] },
    ],
    ["a field the server leaves out", "update_task", { task_id: "KSK-1", assignee_id: "" }],
    ["a deletion", "update_task", { task_id: "KSK-1", status: "Deleted" }],
    ["one passage replaced", "update_task", { task_id: "KSK-1", body_replace: {} }],
    ["nothing at all", "update_task", { task_id: "KSK-1" }],
    [
        "a text changed twice",
        "update_task",
        { task_id: "KSK-1", body_append: "a", body_prepend: "b" },
    ],
    ["a chat without a name", "create_note", { title: "P", note_type: "chat", chat_id: ID }],
    [
        "a thread",
        "create_note",
        { title: "P", note_type: "chat", chat_id: ID, chat_name: "K", thread_id: ID },
    ],
    [
        "a thread in an address",
        "create_note",
        { title: "P", note_type: "chat", chat_id: `/chat/gm/${ID}/thread/${ID}`, chat_name: "K" },
    ],
    [
        "a place in a project for a private note",
        "create_note",
        { title: "P", note_type: "personal", project_id: "Kiosk launch" },
    ],
    ["another place", "create_note", { title: "P", note_type: "wiki" }],
    ["people who are told", "add_comment", { task_id: "KSK-1", body_text: "a" }, { chat: {} }],
])("on the web, because it cannot all be shown: %s", (_, tool, args, more = {}) => {
    expect(change(tool, args, more)).toBeNull();
});

test.each([
    "Done, [@Ada](user:0b0b)",
    "Done, [@Ada]( group:5 )",
    "[](https://a.example)",
    "![plan](https://a.example/p.png)",
    "See <a href='https://a.example'>this</a>",
    "[KSK-1](task:9)",
    "See [this][1]\n\n[1]: https://a.example",
])("on the web, because its text does more than it shows: %s", (body_text) => {
    expect(change("add_comment", { task_id: "KSK-1", body_text })).toBeNull();
});

test("the addresses behind words are told", () => {
    const text =
        "The [invoice](https://a.example/1), <https://b.example>, https://c.example\n\n" +
        "| Who |\n| --- |\n| [https://d.example](https://e.example) |";
    expect(change("add_comment", { task_id: "KSK-1", body_text: text })).not.toBeNull();
    expect(addressesOf(text)).toEqual(["https://a.example/1", "https://e.example"]);
});

test("the task is known by its title when the answer found it", () => {
    const about = change("add_comment", { task_id: "KSK-1", body_text: "Late" })!;
    const found = { entity_type: "task", entity_id: "task:9", task_display_id: "KSK-1" };
    const other = { ...found, entity_id: "task:8", task_display_id: "KSK-11" };
    expect(subjectSource(about, [other, found])).toBe(found);
    expect(subjectSource(about, [other])).toBeUndefined();
});
