import { type Api, ApiError } from "@shared/api";
import { createFavorites, readFavorites } from "@shared/favorites";
import {
    createFinder,
    deviceFinds,
    type Found,
    idOf,
    keptTasks,
    lookedUp,
    readFinds,
} from "@shared/find";
import { createRecent, MOST_RECENT, recentOfRoute, withNames } from "@shared/recent";

const row = (id: string, title: string, over: object = {}) => ({
    id,
    displayId: `KSK-${id}`,
    title,
    status: "Open",
    projectId: 1,
    projectName: "",
    isMilestone: false,
    ...over,
});

const memory = () => {
    const marks = new Map<string, string>();
    return {
        marks,
        mark: async (key: string) => marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void marks.set(key, value),
    };
};

const later = () => new Promise((done) => setTimeout(done, 450));

test("a task id is read in the ways it is typed, and only when that is all", () => {
    expect(idOf("MIP-890")).toEqual({ id: "MIP-890", written: true });
    expect(idOf(" #mip-0890 ")).toEqual({ id: "MIP-890", written: true });
    expect(idOf("ＭＩＰ－８９０")).toEqual({ id: "MIP-890", written: true });
    expect(idOf("mip 890")).toEqual({ id: "MIP-890", written: false });
    expect(idOf("mip890")).toEqual({ id: "MIP-890", written: false });
    expect(idOf("see MIP-890")).toBeNull();
    expect(idOf("MIP-")).toBeNull();
});

test("the device's tasks: one of each, from every kept page, with their project's name", () => {
    const { tasks, projects } = keptTasks([
        { key: "task:3", value: { task: row("3", "Newer title"), children: [row("4", "Part")] } },
        { key: "mine", value: [row("3", "Older title"), row("5", "Mine")] },
        { key: "project:1", value: { rows: [row("6", "In a project")] } },
        { key: "projects", value: [{ id: 1, name: "Kiosk" }] },
        { key: "note-copy:personal:1", value: {} },
    ]);
    expect(tasks.map((task) => task.title)).toEqual([
        "Newer title",
        "Part",
        "Mine",
        "In a project",
    ]);
    expect(tasks.every((task) => task.projectName === "Kiosk")).toBe(true);
    expect(projects).toHaveLength(1);
});

test("on the device, every word in any order, unfinished first", () => {
    const tasks = [
        row("1", "Order printer paper", { status: "Closed" }),
        row("2", "Printer paper order"),
    ] as never;
    const found = deviceFinds("paper order", { tasks, projects: [], notes: null, todos: [] });
    expect(found.tasks.map((task) => task.kind === "task" && task.id)).toEqual(["2", "1"]);
    // Also by what is written in a to-do.
    const todos = [
        {
            id: "5",
            day: "2026-01-05",
            title: "Call",
            done: false,
            notes: [{ type: "paragraph", content: [{ type: "text", text: "the museum" }] }],
        },
    ];
    expect(deviceFinds("museum", { tasks: [], projects: [], notes: null, todos }).todos).toEqual([
        { kind: "todo", id: "5", title: "Call", day: "2026-01-05", done: false },
    ]);
});

test("the server's rows become finds; what cannot be opened is left out", () => {
    const found = readFinds(
        {
            results: [
                { entity_type: "milestone", task_id: 9, task_display_id: "KSK-9", title: "Demo" },
                {
                    entity_type: "note",
                    note_id: "4",
                    note_type: "personal",
                    title: "Plan",
                    context_path: ["My notes", "Visits"],
                    snippet: "the hours are wrong",
                    matched_terms: ["hours"],
                },
                {
                    entity_type: "note_folder",
                    folder_id: 2,
                    folder_scope: "team",
                    title: "Visits",
                },
                { entity_type: "todo", entity_id: "todo:2026-01-05:item:7", title: "Call" },
                { entity_type: "todo", entity_id: "todo:2026-01-05", title: "A whole day" },
                { entity_type: "chat", title: "Not asked for" },
                null,
            ],
        },
        "hours"
    );
    expect(found.map((one) => one.kind)).toEqual(["task", "note", "folder", "todo"]);
    expect(found[0]).toMatchObject({ id: "9", milestone: true, displayId: "KSK-9" });
    // The server does not say whether it is done.
    expect(found[3]).toMatchObject({ day: "2026-01-05", done: null });
    expect(found[1]).toMatchObject({ noteKind: "personal", place: "My notes › Visits" });
    expect((found[1] as { line: unknown }).line).toEqual([
        { text: "the ", found: false },
        { text: "hours", found: true },
        { text: " are wrong", found: false },
    ]);
    expect(() => readFinds({}, "x")).toThrow(ApiError);
});

test("the lines of a person who was blocked are not shown", () => {
    const [found] = readFinds(
        {
            results: [
                {
                    entity_type: "task",
                    task_id: 1,
                    title: "Hours",
                    snippet: "their words",
                    fromBlocked: true,
                },
            ],
        },
        "words"
    );
    expect(found).toMatchObject({ line: undefined });
});

test("the task that the lookup by id found", () => {
    expect(
        lookedUp({ taskId: 4, displayId: "KSK-4", title: "Hours", status: { status: "WIP" } })
    ).toMatchObject({ kind: "task", id: "4", status: "WIP", milestone: false });
    expect(lookedUp({})).toBeNull();
});

test("the server is asked a moment after the typing stops, by words only", async () => {
    const post = jest.fn(async (_path: string, _body: object) => ({ results: [] }));
    const finder = createFinder({
        api: { post } as unknown as Api,
        teamId: "t",
        scope: "tasks",
    });
    finder.ask("pa");
    finder.ask("paper");
    expect(finder.get().server).toBe("asking");
    await later();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]).toEqual([
        "/api/v2/search/",
        expect.objectContaining({
            query: "paper",
            team_id: "t",
            entity_types: ["task", "milestone"],
            use_vector: false,
        }),
    ]);
    expect(finder.get().server).toBe("done");
    finder.ask("");
    expect(finder.get()).toMatchObject({ query: "", items: [], server: "none" });
});

test("asked again, what is there keeps its place and what is new goes to the end", async () => {
    const task = (id: number) => ({ entity_type: "task", task_id: id, title: `Task ${id}` });
    let results = [task(1), task(2)];
    const finder = createFinder({
        api: { post: async () => ({ results }) } as unknown as Api,
        teamId: "t",
        scope: "tasks",
    });
    finder.ask("task");
    await later();
    results = [task(3), task(2), task(1)];
    finder.again();
    expect(finder.get().items).toHaveLength(2);
    await later();
    expect(finder.get().items.map((one) => one.kind === "task" && one.id)).toEqual([
        "1",
        "2",
        "3",
    ]);
});

test("an answer to an earlier question is left alone", async () => {
    let answer = (_: object) => {};
    const finder = createFinder({
        api: { post: () => new Promise((done) => (answer = done)) } as unknown as Api,
        teamId: "t",
        scope: "notes",
    });
    finder.ask("one");
    await later();
    const first = answer;
    finder.ask("two");
    first({ results: [{ entity_type: "note", note_id: "1", note_type: "personal" }] });
    await later();
    expect(finder.get()).toMatchObject({ query: "two", items: [] });
    finder.close();
});

test("what a screen opened, by its route", () => {
    expect(recentOfRoute("chat/[id]", { id: "c" })).toEqual({ kind: "chat", id: "c" });
    expect(recentOfRoute("chat/[id]/thread/[root]", { id: "c", root: "r" })).toEqual({
        kind: "thread",
        id: "c",
        rootId: "r",
    });
    expect(recentOfRoute("note/[id]", { id: "1", kind: "task" })).toEqual({
        kind: "note",
        id: "1",
        noteKind: "task",
    });
    expect(recentOfRoute("note/[id]", { id: "1", kind: "odd" })).toBeNull();
    expect(recentOfRoute("search", { scope: "all" })).toBeNull();
    expect(recentOfRoute("index", undefined)).toBeNull();
});

test("the last opened comes first, once, and is kept on the phone", async () => {
    const store = memory();
    store.marks.set("recent", JSON.stringify([{ kind: "task", id: "old" }]));
    const recent = createRecent({ store });
    for (let i = 0; i < MOST_RECENT + 2; i += 1) await recent.add({ kind: "task", id: `${i}` });
    await recent.add({ kind: "task", id: "5" });
    expect(recent.get()).toHaveLength(MOST_RECENT);
    expect(recent.get()[0]).toEqual({ kind: "task", id: "5" });
    expect(recent.get().filter((item) => item.id === "5")).toHaveLength(1);

    const again = createRecent({ store });
    await again.open();
    expect(again.get()).toEqual(recent.get());
});

test("what the device cannot name is not listed", () => {
    const device = {
        tasks: [row("1", "Known")] as never,
        projects: [{ id: 2, name: "Museum" }],
        notes: null,
    };
    const named = withNames(
        [
            { kind: "task", id: "1" },
            { kind: "task", id: "2" },
            { kind: "project", id: "2" },
            { kind: "project", id: "3" },
            { kind: "note", id: "9", noteKind: "personal" },
            { kind: "chat", id: "c" },
        ],
        device
    );
    expect(named.map((one) => `${one.kind}:${one.id}`)).toEqual(["task:1", "project:2", "chat:c"]);
});

test("the favorites of the web: projects, milestones, folders and notes", () => {
    const found = readFavorites(
        {
            personalNotes: [{ noteId: "1", title: "Mine" }],
            taskNotes: [{ noteId: "2", title: "", displayId: "KSK-4", taskTitle: "Hours" }],
            chatNotes: [],
            folders: [
                { folderId: 3, name: "Visits", scope: "personal" },
                { folderId: 4, name: "Theirs", scope: "team", isExternal: true },
            ],
        },
        { favorites: [{ taskId: 9, displayId: "KSK-9", title: "Demo", status: "WIP" }] },
        { ui_settings: { favoriteProjectIds: [2, 2, "x"] } }
    );
    expect(found.map((one) => `${one.kind}:${one.id}`)).toEqual([
        "project:2",
        "task:9",
        "folder:3",
        "note:1",
        "note:2",
    ]);
    expect(found[4]).toMatchObject({ noteKind: "task", place: "KSK-4 Hours" });
});

test("favorites stay from the last time, and a star set while they load is not missed", async () => {
    const store = memory();
    const note: Found = { kind: "note", id: "1", noteKind: "personal", title: "A", place: "" };
    let list: Found[] = [note];
    let answer = () => {};
    const load = jest.fn(
        () =>
            new Promise<Found[]>((done) => {
                const now = list;
                answer = () => done(now);
            })
    );
    const favorites = createFavorites({ store, load });
    const first = favorites.refresh();
    await later();
    list = [note, { ...note, id: "2" }];
    void favorites.refresh();
    answer();
    await later();
    answer();
    await first;
    expect(load).toHaveBeenCalledTimes(2);
    expect(favorites.get()).toHaveLength(2);

    const offline = createFavorites({
        store,
        load: async () => {
            throw new ApiError("offline");
        },
    });
    await offline.refresh();
    expect(offline.get()).toHaveLength(2);
});
