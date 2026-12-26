import { createViewChoices } from "@shared/view-choices";

function memory() {
    const marks = new Map<string, string>();
    return {
        marks,
        mark: async (key: string) => marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void marks.set(key, value),
    };
}

test("choices are kept for their team and come back at the next opening", async () => {
    const store = memory();
    const first = createViewChoices({ store, teamId: "t1" });
    await first.open();
    first.keep("taskFilters:board:7", '{"tags":[]}');
    first.keep("genos.taskStats.moreAnalytics.u1", "1");
    first.keep("genos.taskStats.moreAnalytics.u1", null);
    first.keep("userId", "u2");

    const next = createViewChoices({ store, teamId: "t1" });
    await next.open();
    expect(next.get()).toEqual({ "taskFilters:board:7": '{"tags":[]}' });
    const other = createViewChoices({ store, teamId: "t2" });
    await other.open();
    expect(other.get()).toEqual({});
});

test("only the listed keys are read back, and the oldest go when there are too many", async () => {
    const store = memory();
    await store.setMark("web.choices.t1", '{"userId":"u2","taskFilters:board:1":1}');
    const choices = createViewChoices({ store, teamId: "t1" });
    await choices.open();
    expect(choices.get()).toEqual({});
    for (let id = 1; id <= 101; id += 1) choices.keep(`taskFilters:board:${id}`, "{}");
    expect(Object.keys(choices.get())).toHaveLength(100);
    expect(choices.get()["taskFilters:board:1"]).toBeUndefined();
    await store.setMark("web.choices.t1", "not json");
    const broken = createViewChoices({ store, teamId: "t1" });
    await broken.open();
    expect(broken.get()).toEqual({});
});
