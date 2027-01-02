/** What is read for "Agent work", and what the device keeps of it. */
import { type Api, ApiError } from "@shared/api";
import { createAgentBoard, READ_LIMIT_MS } from "@shared/agent-board";

const AT = "2026-12-24T09:00:00Z";
const list = (items: object[]) => ({ items, total: items.length });
const board = {
    connected: true,
    today: "2026-12-24",
    active: list([
        {
            task_id: 5,
            display_id: "KSK-5",
            title: "Test the printer",
            project_id: 1,
            project_name: "Kiosk",
            app: "claude",
            at: AT,
            due_date: null,
            updates: [{ kind: "status", status: "WIP", at: AT, app: "claude", name: null }],
        },
    ]),
    finished: list([]),
    planned: list([]),
    unconfirmed: { items: [], total: 3 },
};
const questions = {
    questions: [],
    answered: [
        {
            task_id: 5,
            comment_id: 9,
            question: "Which width?",
            answer: { choice: "80 mm", picked_up: { app: "claude", at: AT } },
        },
        { task_id: 5, comment_id: 10, question: "Closed", closed_with_task: true, answer: null },
    ],
};

function setup(get: Api["get"], marks = new Map<string, string>()) {
    const agents = createAgentBoard({
        store: {
            mark: async (key) => marks.get(key) ?? null,
            setMark: async (key, value) => void marks.set(key, value),
        },
        api: { get } as Api,
        teamId: "t",
        now: () => 1_000,
    });
    return { agents, marks };
}
const server = (async (path: string) =>
    path.startsWith("/api/v2/agent/") ? board : questions) as Api["get"];
const fails = (error: ApiError) =>
    (async () => {
        throw error;
    }) as Api["get"];

test("reads the board and the answers, and keeps them on the device", async () => {
    const { agents, marks } = setup(server);
    await agents.refresh();
    const state = agents.get();
    expect(state.tab).toBe("on");
    expect(state.board!.active.rows[0]).toMatchObject({ taskId: "5", projectId: "1" });
    expect(state.board!.unconfirmed.total).toBe(3);
    // A question that closed with its task has no answer to show.
    expect(state.answered).toEqual([
        expect.objectContaining({
            commentId: 9,
            answer: "80 mm",
            pickedUp: { app: "claude", at: Date.parse(AT) },
        }),
    ]);

    const again = setup(fails(new ApiError("offline")), marks).agents;
    await again.open();
    expect(again.get()).toMatchObject({ tab: "on", status: "ready", asOf: 1_000 });
    await again.refresh();
    expect(again.get()).toMatchObject({ status: "failed", offline: true });
    expect(again.get().board!.active.rows).toHaveLength(1);
});

test.each([
    ["has no such route", fails(new ApiError("not-found", 404))],
    ["answers something else", (async () => ({ detail: "?" })) as Api["get"]],
])("there is no view on a server that %s", async (_, get) => {
    const { agents, marks } = setup(get);
    await agents.check();
    expect(agents.get().tab).toBe("off");
    const later = setup(server, marks).agents;
    await later.open();
    expect(later.get().tab).toBe("off");
});

test("a server that does not answer leaves things as they were", async () => {
    const { agents } = setup(fails(new ApiError("server", 500)));
    await agents.check();
    expect(agents.get().tab).toBe("unknown");
    await agents.refresh();
    expect(agents.get()).toMatchObject({ status: "failed", offline: false, board: null });
});

test("the board is shown before the answers are there", async () => {
    let give = (_: unknown) => {};
    const slow = new Promise<unknown>((resolve) => (give = resolve));
    const { agents } = setup((async (path: string) =>
        path.startsWith("/api/v2/agent/") ? board : slow) as Api["get"]);
    const reading = agents.refresh();
    await new Promise((resolve) => setImmediate(resolve));
    expect(agents.get().status).toBe("ready");
    expect(agents.get().board!.active.total).toBe(1);
    expect(agents.get().answered).toEqual([]);
    give(questions);
    await reading;
    expect(agents.get().answered).toHaveLength(1);
});

test("a read that stays open too long counts as failed", async () => {
    jest.useFakeTimers();
    const { agents } = setup((() => new Promise(() => {})) as Api["get"]);
    const reading = agents.refresh();
    await jest.advanceTimersByTimeAsync(READ_LIMIT_MS);
    await reading;
    expect(agents.get().status).toBe("failed");
    jest.useRealTimers();
});
