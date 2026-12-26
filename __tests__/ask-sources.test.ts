import {
    type AskSource,
    asSources,
    byKey,
    cite,
    citedSources,
    mergeSources,
    SOURCE_SCHEME,
    sourceTarget,
    wordsOf,
} from "@shared/ask-sources";

const source = (entity_type: string, entity_id: string, more: Partial<AskSource> = {}) => ({
    entity_type,
    entity_id,
    ...more,
});
const cited = (answer: string, ...sources: AskSource[]) =>
    cite(answer, byKey(sources), (one) => one.title ?? "Source");
const chat = "8f5e4733-1111-4222-8333-444455556666";

// The same cases as on the web, in `citationDebris.test.ts` and `citationUtils.test.ts`.
test.each([
    ["Per the spike [task:42].", "Per the spike."],
    ["See the note [note:personal:50].", "See the note."],
    ["Uses the API [task:12, task:13].", "Uses the API."],
    ["Uses the API [ task:12 ; note:personal:4 ].", "Uses the API."],
    ["決定した[task:12、task:13]。", "決定した。"],
    ["Done [task:12], [task:13].", "Done."],
    ["A [task:12], [task:13], and B", "A, and B"],
    ["タスクA【task:12】は完了。", "タスクAは完了。"],
    ["タスクA（task:12、task:13）は完了。", "タスクAは完了。"],
    ["Done ([task:42](task:42)).", "Done."],
    ["Hero handoff (task:12) shipped.", "Hero handoff shipped."],
    [`In gm:${chat}:msg:12 they agreed.`, "In they agreed."],
    ["See the [mystery task](task:99) here.", "See the mystery task here."],
    ["Use f() (see task:12) now.", "Use f() (see) now."],
])("names the server did not find leave nothing behind: %s", (answer, expected) => {
    expect(cited(answer)).toBe(expected);
});

test.each([
    "Call f(x) then g() twice.",
    "- [ ] write the doc\n- [x] ship it",
    "See [the docs](https://example.com/a_b) for (more).",
    "[reminder: ship by Friday] and (note: later)",
    "https://genosai.dev/workspace/tasks/project:18",
])("other text stays as it is: %s", (answer) => expect(cited(answer)).toBe(answer));

test("a name with words becomes a link, and an id as its words becomes the title", () => {
    const task = source("task", "task:12", { title: "Print [200] tickets" });
    expect(cited("The [printing](task:12) waits (task:13).", task)).toBe(
        `The [printing](${SOURCE_SCHEME}task:12) waits.`
    );
    expect(cited("See [task:12](task:12).", task)).toBe(
        `See [Print 200 tickets](${SOURCE_SCHEME}task:12).`
    );
});

test("a name in code is an example and stays, and brackets may be in the words of a link", () => {
    const task = source("task", "task:12", { title: "Tickets" });
    for (const answer of [
        "The id `task:12` means that.",
        "```\nGET task:12\n```",
        "```\ntask:12",
    ]) {
        expect(cited(answer, task)).toBe(answer);
        expect(citedSources(answer, [task])).toEqual([]);
    }
    expect(cited("[Fix [mobile] bug](task:12) `x` (task:12).", task)).toBe(
        `[Fix [mobile] bug](${SOURCE_SCHEME}task:12) \`x\`.`
    );
});

test("a chat is found without its prefix and with a wrong end, a task never by a likeness", () => {
    const thread = source("chat", `gm:${chat}:thread:4`);
    const link = `[they](${SOURCE_SCHEME}chat:gm:${chat}:thread:4)`;
    for (const name of [
        `gm:${chat}:thread:4`,
        `chat:gm:${chat}`,
        `chat:gm:${chat}:msg:9`,
        `chat:gm:${chat}:thread:4:msg:9`,
    ]) {
        expect(cited(`[they](${name})`, thread)).toBe(link);
    }
    expect(cited("[it](task:1)", source("task", "task:12"))).toBe("it");
});

test("only what the answer names is shown, and what Genos made", () => {
    const all = [
        source("task", "task:12"),
        source("task", "task:13"),
        source("note", "note:personal:4", { operated: true }),
        source("milestone", "milestone:7", { task_id: "20" }),
        source("task", "task:20", { task_id: "20" }),
    ];
    const shown = (answer: string) => citedSources(answer, all).map((one) => one.entity_id);
    expect(shown("Nothing.")).toEqual(["note:personal:4"]);
    expect(shown("[A](task:12), and `task:13` as an example")).toEqual([
        "task:12",
        "note:personal:4",
    ]);
    expect(shown("The [launch](milestone:7), see [task:20, task:13]")).toEqual([
        "task:13",
        "note:personal:4",
        "milestone:7",
    ]);
});

test("a later list adds to what is known and takes nothing away", () => {
    const first = asSources([
        { entity_type: "chat", entity_id: "dm:5", title: "Ben", message_id: "9", score: 1 },
        { entity_type: "task", entity_id: "task:1", task_id: 1 },
        null,
        { entity_type: "task" },
    ]);
    const merged = mergeSources(
        first,
        asSources([
            { entity_type: "note", entity_id: "note:task:3" },
            { entity_type: "chat", entity_id: "chat:dm:5", title: "", operated: true },
        ])
    );
    expect(merged).toEqual([
        { entity_type: "chat", entity_id: "dm:5", title: "Ben", message_id: "9", operated: true },
        { entity_type: "task", entity_id: "task:1", task_id: "1" },
        { entity_type: "note", entity_id: "note:task:3" },
    ]);
});

test.each<[AskSource, unknown]>([
    [
        source("task", "task:5", { task_id: "5", project_id: "1" }),
        { app: { screen: "task", id: "5", projectId: "1" } },
    ],
    [
        source("note", "note:task:3", { note_type: "task", note_id: "3", project_id: "1" }),
        { app: { screen: "note", id: "3", kind: "task", projectId: "1" } },
    ],
    [
        source("note", "note:personal:3", { note_type: "personal", note_id: "3" }),
        { app: { screen: "note", id: "3", kind: "personal" } },
    ],
    [
        source("note", "note:chat:3", {
            note_type: "chat",
            note_id: "3",
            chat_type: "gm",
            chat_id: chat,
        }),
        { app: { screen: "note", id: "3", kind: "chat" } },
    ],
    [
        source("chat", `gm:${chat}`, { chat_type: "gm", chat_id: chat }),
        { app: { screen: "chat", id: chat } },
    ],
    [
        source("chat", `gm:${chat}`, { chat_type: "gm", chat_id: chat, thread_id: "t1" }),
        { thread: { chatId: chat, rootId: "t1" } },
    ],
    [
        source("milestone", "milestone:7", { project_id: "1", task_id: "20" }),
        { web: "/workspace/tasks/project/1/milestone/7" },
    ],
    [source("todo", "todo:2026-12-25:item:4"), { app: { screen: "todo", id: "4" } }],
    [source("task", "task:5"), null],
    [source("calendar_event", "calendar_event:x"), null],
])("a tap on %j", (one, expected) => expect(sourceTarget(one)).toEqual(expected));

test("a long row of brackets is read quickly", () => {
    const started = Date.now();
    cited("(".repeat(20_000) + " task:12 " + "[".repeat(20_000));
    expect(Date.now() - started).toBeLessThan(5_000);
});

test("copied, a source is only its words, also when they have brackets", () => {
    const known = byKey([source("task", "task:12"), source("task", "task:13")]);
    const copy = (answer: string) => wordsOf(answer, known, (one) => one.entity_id);
    expect(copy("[[Bug] Login fails](task:12) and [print](task:13).")).toBe(
        "[Bug] Login fails and print."
    );
    expect(copy("A [site](https://example.com) stays.")).toBe(
        "A [site](https://example.com) stays."
    );
});
