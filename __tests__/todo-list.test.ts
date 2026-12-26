import { arrange, titleParts, titleText, type TodoEntry } from "@shared/todo-list";
import type { ShownTodo } from "@shared/todos";

const TODAY = "2026-12-26";
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).getTime();
const todo = (id: string, over: Partial<ShownTodo> = {}): ShownTodo => ({
    id,
    key: id,
    day: TODAY,
    title: `To-do ${id}`,
    notes: null,
    done: false,
    doneAt: null,
    parentId: null,
    tagId: null,
    order: 0,
    app: null,
    remindAt: null,
    waits: false,
    refused: false,
    ...over,
});
const isToday = (moment: number) => new Date(moment).getDate() === 26;
const ids = (todos: ShownTodo[], more: Partial<Parameters<typeof arrange>[1]> = {}) =>
    Object.fromEntries(
        Object.entries(arrange(todos, { today: TODAY, isToday, ...more })).map(
            ([group, entries]) => [
                group,
                entries.map((entry: TodoEntry) =>
                    [entry.todo, ...entry.parts].map(({ id }) => id).join(" ")
                ),
            ]
        )
    );

test("today, what is left from before, what comes, and what is done today", () => {
    expect(
        ids([
            todo("own", {}),
            todo("10"),
            todo("9"),
            todo("8", { order: -1 }),
            todo("1", { day: "2026-12-20" }),
            todo("2", { day: "2026-12-25" }),
            todo("3", { day: "2027-01-04" }),
            todo("4", { day: "2026-12-27" }),
            todo("5", { done: true, doneAt: at(26, 8) }),
            todo("6", { done: true, doneAt: at(26, 9), day: "2026-12-20" }),
            todo("7", { done: true, doneAt: at(25) }),
        ])
    ).toEqual({
        today: ["8", "9", "10", "own"],
        earlier: ["2", "1"],
        coming: ["4", "3"],
        done: ["6", "5"],
    });
});

test("parts stand under their to-do; an open one of something done stands alone", () => {
    const parts = [
        todo("2", { parentId: "1" }),
        todo("3", { parentId: "1", done: true, doneAt: at(26) }),
    ];
    expect(ids([todo("1"), ...parts]).today).toEqual(["1 2 3"]);
    expect(ids([todo("1", { done: true, doneAt: at(26) }), ...parts])).toMatchObject({
        today: ["2"],
        done: ["1 3"],
    });
    expect(ids([todo("2", { parentId: "gone" })]).today).toEqual(["2"]);
});

test("one that was ticked just now keeps its place", () => {
    const list = [todo("1", { done: true, doneAt: at(26) }), todo("2")];
    expect(ids(list).today).toEqual(["2"]);
    expect(ids(list, { stays: new Set(["1"]) })).toMatchObject({ today: ["1", "2"], done: [] });
});

test("the tag counts for the whole, with its parts", () => {
    const list = [todo("1", { tagId: 3 }), todo("2", { parentId: "1", tagId: 3 }), todo("4")];
    expect(ids(list, { tag: 3 }).today).toEqual(["1 2"]);
    expect(ids(list, { tag: "none" }).today).toEqual(["4"]);
});

test("the links of a title, as the web app reads them", () => {
    expect(titleParts("Read [the plan](https://a.example/x) first")).toEqual([
        { text: "Read " },
        { text: "the plan", href: "https://a.example/x" },
        { text: " first" },
    ]);
    expect(titleParts("(see https://a.example/b).")).toEqual([
        { text: "(see " },
        { text: "https://a.example/b", href: "https://a.example/b" },
        { text: ")." },
    ]);
    // Not an address that may be opened: it stays as it was written.
    expect(titleParts("[tap](javascript:alert)")).toEqual([{ text: "[tap](javascript:alert)" }]);
    expect(titleText("Read [the plan](https://a.example/x)")).toBe("Read the plan");
    expect(titleParts("")).toEqual([]);
});
