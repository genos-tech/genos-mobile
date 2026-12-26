import { type Api, ApiError, createStreams } from "@shared/api";
import { createAsk } from "@shared/ask";

import { askServer } from "./helpers/ask-server";

const CARD = {
    type: "tool_call_pending_approval",
    step: 2,
    tool_name: "create_task",
    arguments: { title: "Ticket screen" },
    approval_token: "yes-1",
    run_id: "run-1",
};
const DONE = { type: "done", session_id: "s1", run_id: "run-1" };
const text = (words: string) => ({ type: "answer_delta", text: words });

function conversation(options: { get?: Api["get"]; draft?: string } = {}) {
    const server = askServer();
    const kept: string[] = [];
    const tokens = ["a", "b"];
    const ask = createAsk({
        server: {
            api: { get: options.get ?? jest.fn() } as unknown as Api,
            open: createStreams({
                base: "https://api.example.com",
                open: server.open,
                token: async (refused) => (refused ? tokens[1]! : tokens[0]!),
            }),
        },
        teamId: "team",
        locale: () => "ja",
        draft: options.draft,
        keepDraft: (value) => kept.push(value),
        newId: () => "key",
    });
    const send = async (question: string) => {
        ask.write(question);
        ask.send();
        await server.settle();
        return server.last();
    };
    const turn = () => ask.get().turns.at(-1)!;
    return { ask, server, kept, send, turn };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const draw = () => jest.advanceTimersByTime(100);

test("asks nothing before it is sent, and not with an empty field", async () => {
    const { ask, server } = conversation({ draft: "from last time" });
    expect(ask.get().draft).toBe("from last time");
    ask.write("  ");
    ask.send();
    await server.settle();
    expect(server.asked).toHaveLength(0);
});

test("an answer: its steps, its text in pieces, its sources and its conversation", async () => {
    const { ask, server, kept, send, turn } = conversation();
    const first = await send("What is open?");
    expect(first).toMatchObject({
        path: "/api/v2/agent/ask/",
        token: "Bearer a",
        body: { query: "What is open?", team_id: "team", new_conversation: true, locale: "ja" },
    });
    expect(ask.get().draft).toBe("");
    // The copy on the device goes only once the server has the question.
    expect(kept).toEqual(["What is open?"]);
    await first.take();
    expect(kept).toEqual(["What is open?", ""]);
    await first.say({ type: "tool_call_start", step: 1, tool_name: "search_tasks" });
    expect(turn().steps).toEqual([{ step: 1, tool: "search_tasks", state: "running" }]);
    await first.say(
        { type: "tool_call_result", step: 1, tool_name: "search_tasks", summary: "3" },
        { type: "sources", sources: [{ entity_type: "task", entity_id: "task:1" }] },
        { type: "something_new" }
    );
    const line = JSON.stringify(text("残りは"));
    await first.piece(line.slice(0, 20));
    await first.piece(`${line.slice(20)}\n${JSON.stringify(text("一つ"))}\n`);
    expect(turn().answer).toBe("");
    draw();
    expect(turn().answer).toBe("残りは一つ");
    // Its last line has no line break.
    await first.piece(JSON.stringify(DONE));
    await first.end();
    expect(turn()).toMatchObject({
        state: "done",
        answer: "残りは一つ",
        steps: [{ step: 1, tool: "search_tasks", state: "done" }],
        sources: [{ entity_type: "task", entity_id: "task:1" }],
    });
    const second = await send("And then?");
    expect(second.body).toMatchObject({ session_id: "s1", resume: true });
    expect(second.body).not.toHaveProperty("new_conversation");
    expect(ask.get().turns).toHaveLength(2);
    expect(server.asked).toHaveLength(2);
});

test("stopping ends it on the server too, and what came stays", async () => {
    const { ask, send, turn } = conversation();
    const asked = await send("Long one");
    await asked.take();
    await asked.say(text("Three things"), {
        type: "tool_call_start",
        step: 1,
        tool_name: "search_tasks",
    });
    await asked.say(text(" are"));
    ask.stop();
    expect(asked.closed).toBe(true);
    expect(turn()).toMatchObject({ state: "stopped", answer: "Three things are", steps: [] });
    await asked.say(text(" late"), DONE);
    draw();
    expect(turn().answer).toBe("Three things are");
    expect(ask.get().problem).toBeNull();
    // Something was answered, so asking again adds to it.
    ask.again();
    expect(ask.get().turns.map((one) => one.state)).toEqual(["stopped", "running"]);
});

test("a stopped first answer still belongs to its conversation", async () => {
    const { ask, send } = conversation();
    const asked = await send("Summarize the kiosk project");
    await asked.take(200, {}, "s7");
    ask.stop();
    const { body } = await send("Only the open tasks");
    expect(body).toMatchObject({ session_id: "s7", resume: true });
    expect(body).not.toHaveProperty("new_conversation");
});

test("a yes that was perhaps heard stays on the screen when it is asked again", async () => {
    const { ask, server, send, turn } = conversation();
    const asked = await send("Make a task");
    await asked.take();
    await asked.say(CARD);
    void ask.decide("approve");
    await server.settle();
    await server.last().take();
    await server.last().drop();
    expect(turn()).toMatchObject({ state: "lost", decision: "approve", answer: "" });
    ask.again();
    expect(ask.get().turns.map((one) => one.state)).toEqual(["lost", "running"]);
});

test("stopped before the server said a word, the question is not back in the field", async () => {
    const { ask, server, kept, send, turn } = conversation();
    await send("Quick");
    ask.stop();
    await server.settle();
    expect(turn().state).toBe("stopped");
    expect(ask.get()).toMatchObject({ draft: "", problem: null });
    expect(kept.at(-1)).toBe("");
    ask.again();
    expect(ask.get().turns).toHaveLength(1);
});

test.each([
    [429, { limit_reached: true, error: "Upgrade" }, "limit"],
    [429, {}, "busy"],
    [503, { category: "service_unavailable" }, "away"],
    [400, {}, "failed"],
])("refused with %s %j: the question is back, with why", async (status, body, problem) => {
    const { ask, kept, send } = conversation();
    const asked = await send("What is open?");
    await asked.take(status, body);
    expect(ask.get()).toMatchObject({ turns: [], problem, draft: "What is open?" });
    expect(kept.at(-1)).toBe("What is open?");
});

test("without a network the question is back, before what was typed since", async () => {
    const { ask, send } = conversation();
    const asked = await send("First");
    ask.write("Second");
    await asked.drop();
    expect(ask.get()).toMatchObject({ turns: [], problem: "offline", draft: "First\nSecond" });
    await send("First");
    expect(ask.get().problem).toBeNull();
});

test("a refused token is renewed once", async () => {
    const { server, send, turn } = conversation();
    const asked = await send("What is open?");
    await asked.take(401);
    expect(server.asked.map((one) => one.token)).toEqual(["Bearer a", "Bearer b"]);
    await server.last().take();
    await server.last().say(text("Nothing"), DONE);
    expect(turn()).toMatchObject({ state: "done", answer: "Nothing" });
});

test.each(["end", "drop"] as const)(
    "%s without a last word: the connection was lost",
    async (how) => {
        const { ask, send, turn } = conversation();
        const asked = await send("What is open?");
        await asked.take();
        await asked.say(text("Three"));
        await asked[how]();
        expect(turn()).toMatchObject({ state: "lost", answer: "Three" });
        ask.again();
        expect(turn()).toMatchObject({ state: "running", question: "What is open?" });
    }
);

test("minutes of silence are a lost connection", async () => {
    const { send, turn } = conversation();
    const asked = await send("What is open?");
    await asked.take();
    jest.advanceTimersByTime(280_000);
    await asked.say({ type: "tool_call_start", step: 1, tool_name: "search_tasks" });
    jest.advanceTimersByTime(280_000);
    expect(turn().state).toBe("running");
    jest.advanceTimersByTime(20_000);
    expect(turn().state).toBe("lost");
    expect(asked.closed).toBe(true);
});

test.each([
    ["You've run out of AI credits, so this request stopped partway. Or upgrade.", "limit"],
    ["This conversation has grown too long for the AI model to answer in.", "tooLong"],
    ["The AI model declined to answer this request.", "declined"],
    ["Agent did not reach a final answer in 10 steps.", "narrower"],
    ["Agent crashed (ref abc).", "failed"],
])("the server's %s is said in the app's own words", async (message, failure) => {
    const { send, turn } = conversation();
    const asked = await send("What is open?");
    await asked.take();
    await asked.say({ type: "error", message });
    expect(turn()).toMatchObject({ state: "failed", failure });
    expect(JSON.stringify(turn())).not.toContain(message);
});

describe("a change that waits for a yes", () => {
    async function waiting() {
        const all = conversation();
        const asked = await all.send("Make a task");
        await asked.take();
        await asked.say(
            { type: "sources", sources: [{ entity_type: "note", entity_id: "note:task:3" }] },
            CARD
        );
        return all;
    }

    test("shows all of it, and nothing is done yet", async () => {
        const { server, turn } = await waiting();
        expect(turn()).toMatchObject({
            state: "waiting",
            card: { tool: "create_task", args: { title: "Ticket screen" }, more: false },
        });
        expect(server.asked).toHaveLength(1);
        expect(server.last().closed).toBe(true);
    });

    test.each(["approve", "reject"] as const)("%s goes on with the answer", async (decision) => {
        const { ask, server, turn } = await waiting();
        void ask.decide(decision);
        // A second tap does nothing.
        void ask.decide("approve");
        await server.settle();
        expect(server.asked).toHaveLength(2);
        expect(server.last()).toMatchObject({
            path: "/api/v2/agent/decide/",
            body: { run_id: "run-1", approval_token: "yes-1", decision },
        });
        await server.last().take();
        const made = { entity_type: "task", entity_id: "task:9", operated: true };
        await server.last().say({ type: "sources", sources: [made] }, text("Done."), DONE);
        expect(turn()).toMatchObject({ state: "done", answer: "Done.", decision });
        expect(turn().sources.map((one) => one.entity_id)).toEqual(["note:task:3", "task:9"]);
        expect(ask.get().sessionId).toBe("s1");
    });

    test.each([
        [410, "expired", null],
        [409, "settled", null],
        [429, "waiting", "busy"],
        // Perhaps it was heard. The conversation has no id here, so nobody can be asked.
        [503, "lost", null],
    ])("an answer of %s to the yes: %s", async (status, state, problem) => {
        const { ask, server, turn } = await waiting();
        void ask.decide("approve");
        await server.settle();
        await server.last().take(status);
        expect(turn().state).toBe(state);
        expect(ask.get().problem).toBe(problem);
    });

    test("a yes whose answer was lost says so: it may have been done", async () => {
        const { ask, server, turn } = await waiting();
        void ask.decide("approve");
        await server.settle();
        await server.last().take();
        await server.last().drop();
        expect(turn()).toMatchObject({ state: "lost", decision: "approve" });
    });

    test.each([
        ["awaiting_approval", { pending_approval: CARD }, "waiting", "away"],
        ["done", { answer: "Made it." }, "done", null],
    ])(
        "after a yes without an answer the server is asked: %s",
        async (status, more, is, problem) => {
            const row = { run_id: "run-1", query: "Make a task", answer: "", status, ...more };
            const get = (async () => ({ turns: [row] })) as unknown as Api["get"];
            const { ask, server, send, turn } = conversation({ get });
            const asked = await send("Make a task");
            await asked.take(200, {}, "s1");
            await asked.say(CARD);
            void ask.decide("approve");
            await server.settle();
            await server.last().take(503);
            expect(turn().state).toBe(is);
            expect(ask.get().problem).toBe(problem);
        }
    );

    test("another question leaves it behind, and comes back when it is refused", async () => {
        const { ask, send } = await waiting();
        const next = await send("Something else");
        expect(ask.get().turns.map((one) => one.state)).toEqual(["undecided", "running"]);
        await next.take(503);
        expect(ask.get().turns.map((one) => one.state)).toEqual(["waiting"]);
    });
});

describe("earlier conversations", () => {
    const turns = [
        {
            run_id: "1",
            query: "Old",
            answer: "",
            status: "awaiting_approval",
            pending_approval: CARD,
        },
        { run_id: "2", query: "Stopped", answer: "Half", status: "cancelled" },
        {
            run_id: "3",
            query: "Broken",
            answer: "",
            status: "error",
            error: "Agent crashed (ref x).",
        },
        { run_id: "4", query: "No credits", answer: "", status: "error", error: null },
        { run_id: "5", query: "Fine", answer: "Yes", status: "done", sources: [] },
        "nonsense",
        {
            run_id: "6",
            query: "Make it",
            answer: "",
            status: "awaiting_approval",
            pending_approval: CARD,
        },
    ];

    test("one goes on where it was", async () => {
        const get = jest.fn(async () => ({ turns })) as unknown as Api["get"];
        const { ask, server, send } = conversation({ get });
        const opening = ask.open("s/9");
        expect(ask.get()).toMatchObject({ turns: [], opening: { id: "s/9", status: "loading" } });
        await opening;
        expect(get).toHaveBeenCalledWith("/api/v2/agent/sessions/s%2F9/", { team_id: "team" });
        expect(ask.get().turns.map((one) => one.state)).toEqual([
            "undecided",
            "stopped",
            "failed",
            "refused",
            "done",
            "waiting",
        ]);
        expect((await send("Go on")).body).toMatchObject({ session_id: "s/9", resume: true });
        ask.startNew();
        expect(server.last().closed).toBe(true);
        expect(ask.get()).toMatchObject({ turns: [], sessionId: null });
    });

    test.each([
        [new ApiError("not-found", 404, true), "gone"],
        // Not from Genos, so it says nothing about the conversation.
        [new ApiError("not-found", 404), "failed"],
        [new ApiError("offline"), "failed"],
    ])("%s", async (error, status) => {
        const { ask } = conversation({ get: () => Promise.reject(error) });
        await ask.open("s1");
        expect(ask.get().opening).toEqual({ id: "s1", status });
        ask.startNew();
        expect(ask.get().opening).toBeNull();
    });

    test("one that is still being answered is not an empty conversation", async () => {
        const get = (async () => ({ turns: [] })) as unknown as Api["get"];
        const { ask, send } = conversation({ get });
        await ask.open("s1");
        expect(ask.get()).toMatchObject({ opening: { status: "unanswered" }, sessionId: null });
        // A new question does not go into what the person cannot see.
        expect((await send("Else")).body).toMatchObject({ new_conversation: true });
    });

    test("a question that ran a skill runs it again", async () => {
        const skill = { id: "skill-1", version_no: 3, slug: "weekly" };
        const row = { run_id: "1", query: "/weekly go", answer: "", status: "cancelled", skill };
        const get = (async () => ({ turns: [row] })) as unknown as Api["get"];
        const { ask, server } = conversation({ get });
        await ask.open("s1");
        ask.again();
        await server.settle();
        expect(server.last().body).toMatchObject({
            query: "/weekly go",
            skill: { id: "skill-1", version_no: 3 },
        });
    });

    test("the one opened last is shown, whichever comes first", async () => {
        const answers = [Promise.withResolvers<unknown>(), Promise.withResolvers<unknown>()];
        let calls = 0;
        const get = (() => answers[calls++]!.promise) as unknown as Api["get"];
        const { ask } = conversation({ get });
        const both = [ask.open("s1"), ask.open("s2")];
        answers[1]!.resolve({ turns: [turns[4]] });
        answers[0]!.resolve({ turns: [turns[1]] });
        await Promise.all(both);
        expect(ask.get()).toMatchObject({ sessionId: "s2", turns: [{ question: "Fine" }] });
    });

    test("the list, newest first, and a search on the server", async () => {
        const get = jest.fn(async () => ({
            sessions: [
                {
                    session_id: "a",
                    first_query: "A",
                    last_active_at: "2026-12-01T10:00:00Z",
                    turn_count: 1,
                },
                {
                    session_id: "b",
                    first_query: "B",
                    last_active_at: "2026-12-25T10:00:00Z",
                    turn_count: 2,
                    is_pinned: true,
                },
                { first_query: "none" },
            ],
        })) as unknown as Api["get"];
        const { ask } = conversation({ get });
        const found = await ask.sessions(" B ");
        expect(found.map((one) => [one.id, one.turns, one.pinned])).toEqual([
            ["b", 2, true],
            ["a", 1, false],
        ]);
        expect(get).toHaveBeenCalledWith("/api/v2/agent/sessions/", {
            team_id: "team",
            search: "B",
        });
    });
});

test("nothing goes on after a sign-out", async () => {
    const { ask, server, kept, send } = conversation();
    const asked = await send("Mine");
    const heard = jest.fn();
    ask.end();
    ask.subscribe(heard);
    await server.settle();
    expect(asked.closed).toBe(true);
    // It was not taken yet, so it is still on the device.
    expect(kept).toEqual(["Mine"]);
    ask.write("More");
    ask.send();
    ask.again();
    await server.settle();
    expect(server.asked).toHaveLength(1);
    expect(heard).not.toHaveBeenCalled();
});

describe("about one thing", () => {
    const thread = { kind: "thread", chatType: 2, chatId: "c-1", rootId: "m-1" } as const;
    const task = { kind: "task", taskId: 12, label: "KSK-1" } as const;

    test("a thread goes with every question, and nothing is asked before it is sent", async () => {
        const { ask, server, send } = conversation();
        await ask.about(thread);
        expect(server.asked).toHaveLength(0);
        const first = await send("What was decided?");
        expect(first.body).toMatchObject({
            thread_context: { chat_type: 2, chat_id: "c-1", thread_id: "m-1" },
            new_conversation: true,
        });
        await first.take();
        await first.say(DONE);
        await first.end();
        expect((await send("And who?")).body).toMatchObject({
            session_id: "s1",
            thread_context: { thread_id: "m-1" },
        });
    });

    test("a task's conversation comes back as it was, and goes on", async () => {
        const get = jest.fn(async (path: string) =>
            path.endsWith("/task-session/")
                ? {
                      agent_session_id: "s9",
                      turns: [{ run_id: "r1", query: "Status?", answer: "Late", status: "ok" }],
                  }
                : { sessions: [{ session_id: "s9", is_pinned: true }] }
        );
        const { ask, send } = conversation({ get: get as unknown as Api["get"] });
        const opened = ask.about(task);
        // A question now would not know which conversation it belongs to.
        ask.write("early");
        ask.send();
        await opened;
        await jest.advanceTimersByTimeAsync(0);
        expect(ask.get()).toMatchObject({ sessionId: "s9", pinned: true, about: task });
        expect(ask.get().turns.map((one) => one.question)).toEqual(["Status?"]);
        expect(get).toHaveBeenCalledWith("/api/v2/agent/task-session/", {
            team_id: "team",
            task_id: "12",
        });
        expect((await send("And now?")).body).toMatchObject({
            session_id: "s9",
            task_context: { task_id: 12 },
        });
    });

    test("a task whose conversation did not come can be asked about all the same", async () => {
        const get = jest.fn(async () => {
            throw new ApiError("server", 500);
        });
        const { ask, send } = conversation({ get: get as unknown as Api["get"] });
        await ask.about(task);
        const { body } = await send("Status?");
        expect(body).toMatchObject({ task_context: { task_id: 12 } });
        // The server knows the task's conversation: it is not told to begin another.
        expect(body).not.toHaveProperty("new_conversation");
    });

    test("a new conversation is about nothing", async () => {
        const { ask, send } = conversation();
        await ask.about(thread);
        ask.startNew();
        expect((await send("Hello")).body).not.toHaveProperty("thread_context");
    });

    test("a message stands in the field, and goes with the question", async () => {
        const { ask, server, send, turn } = conversation({ draft: "Why" });
        ask.askAbout({ kind: "message", messageId: "m-7", label: "Ben 9:05" });
        expect(server.asked).toHaveLength(0);
        expect(ask.get().draft).toBe("Why #Ben 9:05 ");
        const first = await send("Why #Ben 9:05 is it late?");
        const mentions = [{ type: "message", message_id: "m-7", label: "Ben 9:05" }];
        expect(first.body).toMatchObject({ mentions });
        await first.take();
        await first.say(DONE);
        await first.end();
        ask.again();
        await server.settle();
        expect(server.last().body).toMatchObject({ mentions });
        expect(turn().question).toBe("Why #Ben 9:05 is it late?");
    });

    test("what was taken out of the field is not sent", async () => {
        const { ask, send } = conversation();
        ask.askAbout({ kind: "message", messageId: "m-7", label: "Ben 9:05" });
        expect((await send("What is open?")).body).not.toHaveProperty("mentions");
    });

    test("a refused question keeps what it named", async () => {
        const { ask, send, server } = conversation();
        ask.pick({ kind: "task", taskId: 12, label: "KSK-1" });
        const first = await send("#KSK-1?");
        await first.take(409, { code: "skill_needs_confirmation" });
        expect(ask.get()).toMatchObject({ problem: "skill", draft: "#KSK-1?" });
        ask.send();
        await server.settle();
        expect(server.last().body).toMatchObject({ mentions: [{ task_id: 12 }] });
    });
});

describe("what can be done with an answer", () => {
    async function answered(api: Partial<Api>) {
        const server = askServer();
        let keys = 0;
        const ask = createAsk({
            server: {
                api: api as Api,
                open: createStreams({
                    base: "https://api.example.com",
                    open: server.open,
                    token: async () => "a",
                }),
            },
            teamId: "team",
            locale: () => "en",
            keepDraft: () => {},
            newId: () => `key-${(keys += 1)}`,
        });
        ask.write("Close it");
        ask.send();
        await server.settle();
        const asked = server.last();
        await asked.take();
        await asked.say(
            { type: "tool_call_start", step: 1, tool_name: "update_task" },
            {
                type: "tool_call_result",
                step: 1,
                tool_name: "update_task",
                undo: { step_id: 5, available_until: "2030-01-01T00:00:00Z" },
            },
            text("Done."),
            DONE
        );
        await asked.end();
        return { ask, turn: () => ask.get().turns.at(-1)! };
    }

    test("rated, and rated again to take it back", async () => {
        const post = jest.fn(async () => ({}));
        const { ask, turn } = await answered({ post } as unknown as Partial<Api>);
        await ask.rate(turn().id, 1);
        expect(turn().rating).toBe(1);
        expect(post).toHaveBeenLastCalledWith("/api/v2/agent/runs/run-1/feedback/", {
            rating: 1,
            comment: "",
        });
        await ask.rate(turn().id, 1);
        expect(turn().rating).toBeUndefined();
        expect(post).toHaveBeenLastCalledWith(expect.any(String), { rating: 0, comment: "" });
    });

    test("a note whose answer was lost is asked for again with the same key", async () => {
        const post = jest.fn().mockRejectedValueOnce(new ApiError("offline"));
        post.mockResolvedValue({ noteId: 41 });
        const { ask, turn } = await answered({ post } as unknown as Partial<Api>);
        const words = { userId: "me", fallback: "", intro: String, nameOf: () => "", web: "" };
        expect(await ask.saveAsNote(turn().id, words)).toBe("failed");
        expect(await ask.saveAsNote(turn().id, words)).toBe("saved");
        expect(post.mock.calls.map(([, sent]) => sent.correlation_id)).toEqual(["key-1", "key-1"]);
        expect(turn().noteId).toBe("41");
    });

    test("a rating that was not saved is taken off again", async () => {
        const post = jest.fn(async () => {
            throw new ApiError("offline");
        });
        const { ask, turn } = await answered({ post } as unknown as Partial<Api>);
        await expect(ask.rate(turn().id, -1)).resolves.toBe(false);
        expect(turn().rating).toBeUndefined();
    });

    test("a change can be taken back", async () => {
        const post = jest.fn(async () => ({ action: "restored", skipped: [] }));
        const { ask, turn } = await answered({ post } as unknown as Partial<Api>);
        expect(turn().undo).toMatchObject([{ stepId: 5, tool: "update_task", state: "ready" }]);
        await ask.undo(turn().id, 5);
        expect(post).toHaveBeenCalledWith("/api/v2/agent/runs/run-1/steps/5/undo/", {});
        expect(turn().undo).toMatchObject([{ state: "undone", did: "restored" }]);
    });

    test.each([
        ["changed_since", "refused", "changed"],
        ["expired", "refused", "expired"],
        ["already_undone", "undone", undefined],
        [undefined, "refused", "failed"],
    ])("a refused undo (%s) says why", async (code, state, why) => {
        const post = jest.fn(async () => {
            throw new ApiError("rejected", 409, true, false, false, code);
        });
        const { ask, turn } = await answered({ post } as unknown as Partial<Api>);
        const step = await ask.undo(turn().id, 5);
        expect(step).toMatchObject({ state, ...(why && { why }) });
    });

    test("a conversation is pinned, and unpinned when the server did not take it", async () => {
        const post = jest.fn(async () => ({}));
        const remove = jest.fn(async () => {
            throw new ApiError("offline");
        });
        const { ask } = await answered({ post, delete: remove } as unknown as Partial<Api>);
        await expect(ask.pin("s1", true)).resolves.toBe(true);
        expect(post).toHaveBeenCalledWith("/api/v2/agent/sessions/s1/pin/", {});
        expect(ask.get().pinned).toBe(true);
        await expect(ask.pin("s1", false)).resolves.toBe(false);
        expect(ask.get().pinned).toBe(true);
    });
});

test("what is picked for the field stays when the last question is asked again", async () => {
    const { ask, send, server } = conversation();
    const first = await send("Hello");
    await first.take();
    await first.say(DONE);
    await first.end();
    ask.pick({ kind: "user", userId: "u1", label: "design" });
    ask.askAbout({ kind: "message", messageId: "m-7", label: "Ben 9:05" });
    // The same words after another sign are another thing.
    ask.pick({ kind: "chat", chatType: 2, chatId: "c-1", label: "design" });
    expect(ask.get().picked).toHaveLength(3);
    const second = await send("@design #design hi");
    expect(second.body.mentions).toHaveLength(2);
    await second.take();
    await second.say(DONE);
    await second.end();
    ask.pick({ kind: "task", taskId: 12, label: "KSK-1" });
    ask.again();
    await server.settle();
    expect(ask.get().picked).toEqual([{ kind: "task", taskId: 12, label: "KSK-1" }]);
});
