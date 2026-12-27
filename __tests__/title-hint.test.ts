import { type Api, ApiError } from "@shared/api";
import { createTitleHint } from "@shared/title-hint";

const TASK = {
    taskId: 7,
    displayId: "KSK-7",
    title: "Opening hours text is cut off",
    status: "WIP",
    isMilestone: false,
};

function served({ on = true, answer = { task: TASK } as unknown } = {}) {
    const state = { on, answer, down: false, now: 0 };
    const asked: unknown[] = [];
    const give = async (what: unknown, value: () => unknown) => {
        asked.push(what);
        if (state.down) throw new ApiError("offline");
        return value();
    };
    const api = {
        get: (path: string) => give(path, () => (state.on ? { task_title_hint: true } : {})),
        post: (path: string, body: unknown) => give([path, body], () => state.answer),
    } as unknown as Api;
    return { state, asked, hint: createTitleHint(api, () => state.now) };
}

test("one task that is nearly the same, and the switch is asked for once", async () => {
    const { hint, asked } = served();
    const found = { ...TASK, id: "7", taskId: undefined };
    expect(await hint.find(1, "The opening hours are cut off")).toEqual(found);
    expect(await hint.find(1, "The opening hours are cut")).toEqual(found);
    expect(asked).toEqual([
        "/api/v2/runtime-config/",
        ["/api/v2/task/titleHint/", { projectId: 1, title: "The opening hours are cut off" }],
        ["/api/v2/task/titleHint/", { projectId: 1, title: "The opening hours are cut" }],
    ]);
});

test("while it is off no title leaves the phone, and it is seen when it is turned on", async () => {
    const { hint, asked, state } = served({ on: false });
    expect(await hint.find(1, "The opening hours")).toBeNull();
    state.on = true;
    expect(await hint.find(1, "The opening hours")).toBeNull();
    expect(asked).toEqual(["/api/v2/runtime-config/"]);
    state.now = 10 * 60_000;
    expect(await hint.find(1, "The opening hours")).not.toBeNull();
});

test("no answer is silent, and the next title asks again", async () => {
    const { hint, state } = served();
    state.down = true;
    expect(await hint.find(1, "The opening hours")).toBeNull();
    state.down = false;
    expect(await hint.find(1, "The opening hours")).not.toBeNull();
});

test("nothing that is not a task is shown, and a letter or two are not asked about", async () => {
    for (const answer of [null, {}, { task: null }, { task: { taskId: 7 } }, { task: "x" }]) {
        expect(await served({ answer }).hint.find(1, "The opening hours")).toBeNull();
    }
    const { hint, asked } = served();
    expect(await hint.find(1, "Th")).toBeNull();
    expect(asked).toEqual([]);
    expect(await createTitleHint(null).find(1, "The opening hours")).toBeNull();
});
