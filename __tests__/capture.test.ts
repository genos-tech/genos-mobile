/** Quick capture against a server that keeps what it is sent, with the real store. */
import { migrate, createStore } from "@/features/offline/store";
import { type Api, ApiError, createApi } from "@shared/api";
import { type Capture, createCapture } from "@shared/capture";
import { createChoices } from "@shared/choices";
import { createCaptureServer, titleOf } from "@shared/capture-server";

import { nodeDatabase } from "./helpers/node-database";

const START = Date.parse("2026-12-24T09:00:00Z");
const MINUTE = 60_000;
const me = { userId: "me", name: "Mika" };

type Row = { id: number; title: string; body: Record<string, unknown> };
type Trouble = (api: { path: string; make: () => unknown }) => unknown;

/** As genos-api does: it keeps one item for one `correlation_id`. */
function fakeServer() {
    const rows: Record<string, Row[]> = { todo: [], task: [], note: [] };
    const calls: string[] = [];
    /** The id each create came with, in order. */
    const sentIds: unknown[] = [];
    const used = new Map<unknown, { kind: string; id: number }>();
    const reminders: { path: string; body: unknown }[] = [];
    let trouble: Trouble | null = null;
    let lasting = false;
    let offline = false;
    let ids = 0;
    const make = (kind: string, body: Record<string, unknown>): number => {
        const earlier = used.get(body.correlation_id);
        if (earlier) {
            if (earlier.kind !== kind) throw new ApiError("rejected", 409);
            if (rows[kind]!.some((row) => row.id === earlier.id)) return earlier.id;
            const code = "correlation_item_unavailable";
            throw new ApiError("rejected", 410, false, false, false, code);
        }
        const row = { id: (ids += 1), title: String(body.title), body };
        rows[kind]!.push(row);
        used.set(body.correlation_id, { kind, id: row.id });
        return row.id;
    };
    const down = () => {
        if (offline) throw new ApiError("offline");
    };
    const api: Api = {
        async get<T>(path: string) {
            calls.push(`GET ${path}`);
            down();
            const answers: Record<string, () => unknown> = {
                "/api/v2/team/getMyTeams/": () => [],
                "/api/v2/project/projects/": () => [
                    { projectId: 1, projectName: "Kiosk launch", isJoined: true },
                    { projectId: 2, projectName: "Not mine", isJoined: false },
                    { projectId: 3, projectName: "Old", isJoined: true, archived: true },
                    { projectId: 4, projectName: "Shared", isJoined: true, hostTeamId: "t9" },
                ],
                "/api/v2/project/members/": () => ({
                    project_members: [
                        { attendee__id: "me", attendee__username: "Mika" },
                        { attendee__id: "ben", attendee__username: "Ben" },
                    ],
                }),
            };
            return answers[path]!() as T;
        },
        async post<T>(path: string, body: unknown) {
            calls.push(`POST ${path}`);
            const data = body as Record<string, unknown>;
            if (!path.endsWith("/reminder/")) sentIds.push(data.correlation_id);
            down();
            if (path.endsWith("/reminder/")) {
                reminders.push({ path, body });
                return {} as T;
            }
            const create = () => {
                if (path === "/api/v2/task/") return { task: { task_id: make("task", data) } };
                if (path === "/api/v2/note/personal/") return { noteId: make("note", data) };
                return { itemId: make("todo", data) };
            };
            const now = trouble;
            if (!lasting) trouble = null;
            return (now ? now({ path, make: create }) : create()) as T;
        },
        put: async <T>() => ({}) as T,
        async delete(path, query) {
            calls.push(`DELETE ${path}`);
            down();
            const kind = path.includes("note") ? "note" : "todo";
            const id = Number(query?.note_id ?? path.split("/").at(-2));
            const make = () => {
                if (!rows[kind]!.some((row) => row.id === id)) {
                    throw new ApiError("not-found", 404, true);
                }
                rows[kind] = rows[kind]!.filter((row) => row.id !== id);
            };
            const now = trouble;
            if (!lasting) trouble = null;
            if (now) now({ path, make });
            else make();
        },
    };
    return {
        api,
        rows,
        calls,
        sentIds,
        reminders,
        /** What happens to the next thing that is sent. */
        next: (what: Trouble) => void (trouble = what),
        /** What happens to everything that is sent, until `calm`. */
        always(what: Trouble) {
            trouble = what;
            lasting = true;
        },
        calm() {
            trouble = null;
            lasting = false;
        },
        offline: (value: boolean) => void (offline = value),
        made: () => Object.values(rows).flatMap((list) => list.map((row) => row.title)),
        /** How often something was sent to be made. */
        creates: () =>
            calls.filter((call) => call.startsWith("POST") && !call.endsWith("/reminder/")).length,
    };
}
type Server = ReturnType<typeof fakeServer>;

/** It was made, and the answer did not arrive. */
const lostAnswer: Trouble = ({ make }) => {
    make();
    throw new ApiError("offline");
};
/** It did not arrive, which looks the same from here. */
const lostRequest: Trouble = () => {
    throw new ApiError("offline");
};
const answersWith =
    (error: ApiError): Trouble =>
    () => {
        throw error;
    };

let capture: Capture;
const openCaptures: Capture[] = [];

async function setup(server: Server | null = fakeServer()) {
    const database = nodeDatabase();
    await migrate(database);
    const store = createStore(database);
    let ids = 0;
    /** The last project is kept on the device, as in the app. */
    const choices = createChoices();
    const start = async () => {
        await choices.open(store);
        const made = createCapture({
            store,
            server: server ? createCaptureServer(server.api, "me", "t1") : null,
            me,
            newId: () => `c${(ids += 1)}`,
            today: () => new Date(Date.now()).toISOString().slice(0, 10),
            lastProject: {
                get: () => choices.get().project,
                set: (project) => choices.set({ project }),
            },
        });
        openCaptures.push(made);
        await made.open();
        return made;
    };
    capture = await start();
    return {
        server: server!,
        store,
        /** The app is ended at any moment, and opened again. */
        async restart() {
            capture.stop();
            choices.close();
            capture = await start();
        },
    };
}
const open = () => true;
const closed = () => false;
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    jest.useFakeTimers({ now: START });
});
afterEach(() => {
    openCaptures.splice(0).forEach((one) => one.stop());
    jest.useRealTimers();
});

test("a to-do for today, saved at once", async () => {
    const { server, store } = await setup();
    await capture.change({ text: "Call the print shop\nAsk for 80 mm" });
    expect(await capture.save(open)).toBe("saved");
    expect(server.rows.todo).toMatchObject([
        {
            title: "Call the print shop",
            body: {
                team_id: "t1",
                local_date: "2026-12-24",
                notes: [{ type: "paragraph", content: [{ text: "Ask for 80 mm" }] }],
            },
        },
    ]);
    expect(capture.get()).toMatchObject({
        draft: { text: "" },
        items: [],
        notice: { kind: "saved", canUndo: true },
    });
    expect(await store.captured()).toEqual([]);
    await pass(4_000);
    expect(capture.get().notice).toBeNull();
});

test("a task goes to the project used last, and a note keeps its lines", async () => {
    const { server, restart } = await setup();
    await capture.refreshProjects();
    expect(capture.get().projects.map(({ name }) => name)).toEqual(["Kiosk launch", "Shared"]);
    expect((await capture.people()).map(({ name }) => name)).toEqual(["Mika", "Ben"]);
    await capture.change({
        kind: "task",
        text: "Danish version",
        project: capture.get().projects[1]!,
        person: { userId: "ben", name: "Ben" },
        due: "2026-12-26",
    });
    expect(await capture.save(open)).toBe("saved");
    expect(server.rows.task![0]!.body).toMatchObject({
        team: "t9",
        project: 4,
        assignee: "ben",
        reporter: "me",
        due_date: "2026-12-26",
        status: "Open",
    });
    // A task cannot be taken back: the server would delete it for good.
    expect(capture.get().notice).toMatchObject({ kind: "saved", canUndo: false });

    await restart();
    expect(capture.get().project).toMatchObject({ name: "Shared" });
    await capture.change({ kind: "note", text: "One\nTwo" });
    expect(await capture.save(open)).toBe("saved");
    expect(server.rows.note![0]).toMatchObject({ title: "One", body: { user_id: "me" } });
});

test("a long first line is cut for the title and kept whole below it", async () => {
    const { server } = await setup();
    const text = `${"a".repeat(198)}😀 end`;
    expect(titleOf(text)).toBe(`${"a".repeat(198)}…`);
    await capture.change({ text });
    await capture.save(open);
    expect(server.rows.todo![0]!.body.notes).toMatchObject([{ content: [{ text }] }]);
});

test("a last project that is gone falls back to the first one", async () => {
    const { store, restart } = await setup();
    await store.setMark("choices", JSON.stringify({ project: 99 }));
    await restart();
    await capture.refreshProjects();
    expect(capture.get().project).toMatchObject({ name: "Kiosk launch" });
});

test("a written task stays with its project when another is looked at meanwhile", async () => {
    const { store, restart } = await setup();
    await capture.refreshProjects();
    await capture.change({ kind: "task", text: "Danish version" });
    expect(capture.get().project).toMatchObject({ name: "Kiosk launch" });
    // Another project was opened, and the app ended.
    await store.setMark("choices", JSON.stringify({ project: 4 }));
    await restart();
    await capture.refreshProjects();
    capture.begin();
    expect(capture.get().project).toMatchObject({ name: "Kiosk launch" });
});

test("the text is there again after the app was ended while it was typed", async () => {
    const { restart, store } = await setup();
    void capture.change({ text: "Call" });
    void capture.change({ text: "Call the" });
    await capture.change({ text: "Call the print shop", kind: "note" });
    await restart();
    expect(capture.get().draft).toMatchObject({ text: "Call the print shop", kind: "note" });
    await capture.change({ text: "" });
    expect(await store.captureDraft()).toBeNull();
});

test("without a network it is kept, not sent, and sent once when there is one", async () => {
    const { server, restart } = await setup();
    server.offline(true);
    await capture.change({ text: "Buy tape" });
    expect(await capture.save(open)).toBe("kept");
    expect(capture.get().notice).toMatchObject({ kind: "kept", canUndo: true });
    // Nothing was sent, so nothing can be there twice.
    expect(server.calls.filter((call) => call.startsWith("POST"))).toEqual([]);
    await restart();
    expect(capture.get().items).toHaveLength(1);
    // The next day: it still belongs to the day it was written for.
    await pass(24 * 60 * MINUTE);
    server.offline(false);
    await capture.onConnected();
    await capture.onConnected();
    await pass(10 * MINUTE);
    expect(server.made()).toEqual(["Buy tape"]);
    expect(server.rows.todo![0]!.body.local_date).toBe("2026-12-24");
    expect(capture.get().items).toEqual([]);
});

test.each(["todo", "task", "note"] as const)(
    "%s: made, but the answer was lost: sent again at once, and it stays one",
    async (kind) => {
        const { server } = await setup();
        await capture.refreshProjects();
        await capture.change({ kind, text: "Once" });
        server.next(lostAnswer);
        const before = server.calls.length;
        expect(await capture.save(open)).toBe("saved");
        expect(server.made()).toEqual(["Once"]);
        expect(capture.get().items).toEqual([]);
        // The same request again, and nothing is looked up.
        expect(server.calls.slice(before).map((call) => call.split(" ")[0])).toEqual([
            "POST",
            "POST",
        ]);
        expect(server.sentIds).toEqual(["c1", "c1"]);
    }
);

test("the answer and the network were lost, and the app was ended: still once", async () => {
    const { server, restart } = await setup();
    await capture.change({ text: "Once" });
    server.next(({ make }) => {
        make();
        server.offline(true);
        throw new ApiError("offline");
    });
    expect(await capture.save(open)).toBe("kept");
    // It may be there, so it cannot just be taken back.
    expect(capture.get().notice).toMatchObject({ kind: "kept", canUndo: false });
    await restart();
    server.offline(false);
    await capture.onConnected();
    await pass(20 * MINUTE);
    expect(server.made()).toEqual(["Once"]);
    expect(capture.get().items).toEqual([]);
});

test("the app was ended while it was being sent: still once", async () => {
    const { server, restart } = await setup();
    await capture.change({ text: "Once" });
    server.next(({ make }) => {
        make();
        return new Promise(() => {});
    });
    void capture.save(open);
    await pass(1_000);
    await restart();
    await capture.onConnected();
    expect(server.made()).toEqual(["Once"]);
    expect(capture.get().items).toEqual([]);
});

test("a request that never arrived is sent again at once", async () => {
    const { server } = await setup();
    await capture.change({ text: "Late" });
    server.next(lostRequest);
    expect(await capture.save(open)).toBe("saved");
    expect(server.made()).toEqual(["Late"]);
});

test("two lost tries: it waits, is tried after longer pauses, and is one", async () => {
    const { server } = await setup();
    server.always(lostRequest);
    await capture.change({ text: "Later" });
    expect(await capture.save(open)).toBe("kept");
    // It may be there, so it cannot just be taken back.
    expect(capture.get().notice).toMatchObject({ kind: "kept", canUndo: false });
    expect(server.creates()).toBe(2);
    await pass(5_000);
    expect(server.creates()).toBe(4);
    await pass(5_000);
    expect(server.creates()).toBe(4);
    server.calm();
    await pass(10 * MINUTE);
    expect(server.made()).toEqual(["Later"]);
    expect(capture.get().items).toEqual([]);
    expect(new Set(server.sentIds)).toEqual(new Set(["c1"]));
});

test("a request the server finishes after the phone stopped waiting is not doubled", async () => {
    const { server } = await setup();
    await capture.change({ text: "Slow" });
    server.next(({ make }) => {
        setTimeout(make, 50_000);
        throw new ApiError("offline");
    });
    expect(await capture.save(open)).toBe("saved");
    await pass(20 * MINUTE);
    expect(server.made()).toEqual(["Slow"]);
});

test("the same words twice on purpose are two, each with its own id", async () => {
    const { server } = await setup();
    await capture.change({ text: "Water" });
    await capture.save(open);
    await capture.change({ text: "Water" });
    server.next(lostAnswer);
    expect(await capture.save(open)).toBe("saved");
    server.offline(true);
    for (let i = 0; i < 2; i += 1) {
        await capture.change({ text: "Water" });
        await capture.save(open);
    }
    server.offline(false);
    server.next(lostAnswer);
    await capture.onConnected();
    await pass(20 * MINUTE);
    expect(server.made()).toEqual(["Water", "Water", "Water", "Water"]);
    expect(new Set(server.sentIds)).toEqual(new Set(["c1", "c2", "c3", "c4"]));
});

test("made, then deleted before the answer arrived: dropped, not made again", async () => {
    const { server, store } = await setup();
    await capture.change({ text: "Gone", remindAt: START + 60 * MINUTE });
    server.next(({ make }) => {
        make();
        server.rows.todo = [];
        throw new ApiError("offline");
    });
    expect(await capture.save(open)).toBe("saved");
    expect(capture.get()).toMatchObject({ draft: { text: "" }, items: [] });
    expect(capture.get().notice).toMatchObject({ canUndo: false });
    expect(await store.captured()).toEqual([]);
    await pass(20 * MINUTE);
    expect(server.made()).toEqual([]);
    expect(server.reminders).toEqual([]);
});

test.each([
    ["genos-api", { error: "Gone.", code: "correlation_item_unavailable" }],
    [undefined, { message: "Gone" }],
    [undefined, null],
])("what a 410 says is read from its answer (%s)", async (from, body) => {
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({ status: 410, json: async () => body }),
        token: async () => "a",
    });
    await expect(api.post("/api/v2/task/", {})).rejects.toMatchObject({
        kind: "rejected",
        code: from ? "correlation_item_unavailable" : undefined,
    });
});

test.each([409, 429])("the code of a %i refusal is read too", async (status) => {
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({ status, json: async () => ({ error: "No.", code: "block_limit" }) }),
        token: async () => "a",
    });
    await expect(api.post("/api/v3/blocks/", {})).rejects.toMatchObject({ code: "block_limit" });
});

test("a 410 of something in between keeps the text", async () => {
    const { server } = await setup();
    await capture.change({ text: "Mine" });
    server.next(answersWith(new ApiError("rejected", 410)));
    expect(await capture.save(open)).toBe("refused");
    expect(capture.get().draft.text).toBe("Mine");
});

test("a lost answer, then an answer of something in between: it waits, and is one", async () => {
    const { server } = await setup();
    await capture.change({ text: "Once" });
    server.next((call) => {
        server.next(answersWith(new ApiError("forbidden", 403)));
        return lostAnswer(call);
    });
    expect(await capture.save(open)).toBe("kept");
    // Not given back to the sheet: saved again from there it would be a second one.
    expect(capture.get()).toMatchObject({ draft: { text: "" }, notice: { canUndo: false } });
    expect(capture.get().items).toMatchObject([{ stopped: null }]);
    await pass(MINUTE);
    expect(server.made()).toEqual(["Once"]);
    expect(capture.get().items).toEqual([]);
});

test("the server had a problem twice: the text is in the sheet again, and nowhere else", async () => {
    const { server, store } = await setup();
    await capture.change({ text: "Again" });
    server.always(answersWith(new ApiError("server", 500)));
    expect(await capture.save(open)).toBe("failed");
    expect(capture.get()).toMatchObject({ draft: { text: "Again" }, items: [], notice: null });
    expect(await store.captured()).toEqual([]);
    expect(await store.captureDraft()).toMatchObject({ text: "Again" });
    server.calm();
    expect(await capture.save(open)).toBe("saved");
    expect(server.made()).toEqual(["Again"]);
});

test("after a lost answer, server trouble never tells it as not saved", async () => {
    const { server } = await setup();
    await capture.change({ text: "Once" });
    server.next((call) => {
        // The server goes down right after it made it, as at a release.
        server.always(answersWith(new ApiError("server", 503)));
        return lostAnswer(call);
    });
    expect(await capture.save(open)).toBe("kept");
    await pass(60 * MINUTE);
    expect(capture.get().items).toMatchObject([{ stopped: null, refusals: 0 }]);
    server.calm();
    await pass(10 * MINUTE);
    expect(server.made()).toEqual(["Once"]);
    expect(capture.get().items).toEqual([]);
});

test("a problem that passes is not told: the second try saves it", async () => {
    const { server } = await setup();
    await capture.change({ text: "Again" });
    server.next(answersWith(new ApiError("server", 503)));
    expect(await capture.save(open)).toBe("saved");
    expect(server.made()).toEqual(["Again"]);
});

test.each([
    ["refused", new ApiError("rejected", 400)],
    ["refused", new ApiError("rejected", 409)],
    ["refused", new ApiError("forbidden", 403, true)],
    ["refused", new ApiError("not-found", 404, true)],
    ["limit", new ApiError("server", 429, false, false, true)],
] as const)("the server says no (%s)", async (outcome, error) => {
    const { server } = await setup();
    await capture.change({ text: "No" });
    server.next(answersWith(error));
    expect(await capture.save(open)).toBe(outcome);
    expect(capture.get().draft.text).toBe("No");

    // With the sheet closed it waits for the person, and is not sent again and again.
    server.next(answersWith(error));
    expect(await capture.save(closed)).toBe("kept");
    const [item] = capture.get().items;
    expect(item).toMatchObject({ stopped: "refused", text: "No" });
    expect(capture.get().notice).toBeNull();
    const calls = server.calls.length;
    await pass(60 * MINUTE);
    expect(server.calls).toHaveLength(calls);
    await capture.change({ text: "typed since" });
    await capture.edit(item!.id);
    expect(capture.get()).toMatchObject({ draft: { text: "No\ntyped since" }, items: [] });
});

test("a connection that is gone without anybody knowing: nothing is sent into it", async () => {
    const { server } = await setup();
    await capture.onConnected();
    await capture.change({ text: "One" });
    await capture.save(open);
    await pass(MINUTE);
    server.offline(true);
    await capture.change({ text: "Two" });
    expect(await capture.save(open)).toBe("kept");
    expect(server.calls.filter((call) => call.startsWith("POST"))).toHaveLength(1);
    // So it does not have to wait either, and can be taken back.
    expect(capture.get().notice).toMatchObject({ canUndo: true });
    server.offline(false);
    capture.onDropped();
    await capture.onConnected();
    expect(server.made()).toEqual(["One", "Two"]);
});

test("a 403 that may come from something in between is tried again, but not for ever", async () => {
    const { server } = await setup();
    await capture.change({ text: "No" });
    server.always(answersWith(new ApiError("forbidden", 403)));
    expect(await capture.save(closed)).toBe("kept");
    expect(capture.get().items).toMatchObject([{ stopped: null }]);
    await pass(60 * MINUTE);
    expect(capture.get().items).toMatchObject([{ stopped: "refused", refusals: 5 }]);
    expect(server.made()).toEqual([]);
});

test("a task whose project was left after a lost try is told as refused", async () => {
    const { server } = await setup();
    await capture.refreshProjects();
    await capture.change({ kind: "task", text: "Left" });
    server.next((call) => {
        server.next(answersWith(new ApiError("not-found", 404, true)));
        return lostRequest(call);
    });
    expect(await capture.save(open)).toBe("refused");
    expect(capture.get()).toMatchObject({ draft: { text: "Left" }, items: [] });
    expect(server.made()).toEqual([]);
});

test("the project that is shown stays when the server's list changes its order", async () => {
    const { server } = await setup();
    await capture.refreshProjects();
    expect(capture.get().project).toMatchObject({ name: "Kiosk launch" });
    const get = server.api.get;
    server.api.get = async <T>(path: string) => {
        const answer = await get<unknown[]>(path);
        return (path.includes("projects") ? answer.toReversed() : answer) as T;
    };
    await capture.refreshProjects();
    expect(capture.get().projects[0]).toMatchObject({ name: "Shared" });
    expect(capture.get().project).toMatchObject({ name: "Kiosk launch" });
});

test("half written yesterday and saved today: it is for today, with no old reminder", async () => {
    const { server } = await setup();
    await capture.change({ text: "Call", day: "2026-12-24", remindAt: START + 60 * MINUTE });
    await pass(24 * 60 * MINUTE);
    capture.begin();
    expect(capture.get().draft).toMatchObject({ text: "Call", day: null, remindAt: null });
    await capture.save(open);
    expect(server.rows.todo![0]!.body.local_date).toBe("2026-12-25");
    expect(server.reminders).toEqual([]);
});

test("a long wait does not hold the person up", async () => {
    const { server } = await setup();
    await capture.change({ text: "Slow" });
    server.next(({ make }) => new Promise((resolve) => setTimeout(() => resolve(make()), 12_000)));
    const saving = capture.save(open);
    await pass(8_000);
    expect(await saving).toBe("kept");
    await pass(4_000);
    expect(server.made()).toEqual(["Slow"]);
    expect(capture.get().items).toEqual([]);
});

test("a to-do whose tag was deleted meanwhile is saved without it", async () => {
    const { server } = await setup();
    await capture.change({ kind: "todo", text: "Tagged", tagId: 5 });
    server.next(answersWith(new ApiError("rejected", 400)));
    expect(await capture.save(open)).toBe("saved");
    expect(server.rows.todo).toMatchObject([{ title: "Tagged", body: { category_id: null } }]);
});

test.each(["todo", "note"] as const)("%s: undo takes it back into the sheet", async (kind) => {
    const { server } = await setup();
    await capture.change({ kind, text: "Oops" });
    await capture.save(open);
    await capture.change({ text: "new" });
    expect(await capture.undo()).toBe(true);
    expect(server.made()).toEqual([]);
    expect(capture.get().draft).toMatchObject({ kind, text: "Oops\nnew" });
});

test("undo that did not work says so, and the text is not in two places", async () => {
    const { server } = await setup();
    await capture.change({ text: "Stays" });
    await capture.save(open);
    server.offline(true);
    expect(await capture.undo()).toBe(false);
    expect(capture.get()).toMatchObject({ draft: { text: "" }, notice: { kind: "not-undone" } });
    expect(server.made()).toEqual(["Stays"]);
});

test.each([
    ["answer", lostAnswer],
    ["request", lostRequest],
])("undo whose %s was lost: deleted again, and the text comes back", async (_, trouble) => {
    const { server } = await setup();
    await capture.change({ text: "Oops" });
    await capture.save(open);
    server.next(trouble);
    expect(await capture.undo()).toBe(true);
    expect(server.made()).toEqual([]);
    expect(capture.get()).toMatchObject({ draft: { text: "Oops" }, notice: null });
});

test("undo while the network comes back: it is not sent as well", async () => {
    const { server } = await setup();
    server.offline(true);
    await capture.change({ text: "Wait" });
    await capture.save(open);
    server.offline(false);
    const undone = capture.undo();
    const connected = capture.onConnected();
    // Typed while it is taken back.
    void capture.change({ text: `${capture.get().draft.text} a bit` });
    expect(await undone).toBe(true);
    await connected;
    await pass(20 * MINUTE);
    expect(server.made()).toEqual([]);
    expect(capture.get()).toMatchObject({ draft: { text: "Wait a bit" }, items: [] });
});

test("undo of what was not sent yet", async () => {
    const { server } = await setup();
    server.offline(true);
    await capture.change({ text: "Wait" });
    await capture.save(open);
    expect(await capture.undo()).toBe(true);
    server.offline(false);
    await capture.onConnected();
    await pass(10 * MINUTE);
    expect(server.made()).toEqual([]);
    expect(capture.get().draft.text).toBe("Wait");
});

test("a reminder is set after the to-do, and tried again on its own", async () => {
    const { server, restart } = await setup();
    const at = START + 60 * MINUTE;
    await capture.change({ text: "Call", remindAt: at });
    const post = server.api.post;
    server.api.post = async (path, body) => {
        if (path.endsWith("/reminder/")) throw new ApiError("offline");
        return post(path, body);
    };
    expect(await capture.save(open)).toBe("saved");
    // It is saved, so nothing is shown as waiting.
    expect(capture.get().items).toEqual([]);
    server.api.post = post;
    await restart();
    await capture.onConnected();
    expect(server.made()).toEqual(["Call"]);
    expect(server.reminders).toEqual([
        {
            path: "/api/v2/todo/items/1/reminder/",
            body: { remindAt: new Date(at).toISOString() },
        },
    ]);
    await pass(20 * MINUTE);
    expect(server.reminders).toHaveLength(1);
});

test("a reminder whose time passed without a network comes as soon as it can", async () => {
    const { server } = await setup();
    server.offline(true);
    await capture.change({ text: "Call", remindAt: START + 20 * MINUTE });
    await capture.save(open);
    await pass(60 * MINUTE);
    server.offline(false);
    await capture.onConnected();
    const { remindAt } = server.reminders[0]!.body as { remindAt: string };
    expect(Date.parse(remindAt)).toBeGreaterThan(Date.now());
});

test("a device that cannot keep it says so, and the text stays in the sheet", async () => {
    const { store, server } = await setup();
    await capture.change({ text: "Full" });
    jest.spyOn(store, "moveCapture").mockRejectedValueOnce(new Error("full"));
    await expect(capture.save(open)).rejects.toThrow("full");
    expect(capture.get().draft.text).toBe("Full");
    expect(server.made()).toEqual([]);
});

test("a build with no servers keeps everything", async () => {
    await setup(null);
    await capture.change({ text: "Here" });
    expect(await capture.save(open)).toBe("kept");
    expect(capture.get().items).toHaveLength(1);
});

const source = {
    href: "https://genosai.dev/workspace/chat/gm/c1/message/7",
    from: "From GM",
};
const words = "Check the sign\nBefore Monday";
const link = {
    type: "paragraph",
    content: [
        { type: "text", text: "From GM: ", styles: { italic: true } },
        { type: "link", href: source.href, content: [{ text: source.href }] },
    ],
};

test("a message becomes a to-do with a link back, once also after a lost answer", async () => {
    const { server } = await setup();
    await capture.take({ kind: "todo", text: words, project: null, source });
    capture.begin();
    expect(capture.get().draft).toMatchObject({ kind: "todo", text: words });
    server.next(lostAnswer);
    expect(await capture.save(open)).toBe("saved");
    expect(server.made()).toEqual(["Check the sign"]);
    expect(server.rows.todo![0]!.body.notes).toMatchObject([
        { content: [{ text: "Before Monday" }] },
        link,
    ]);
});

test("a message becomes a task of its project, and the link lasts with no network", async () => {
    const { server, restart } = await setup();
    await capture.refreshProjects();
    const project = capture.get().projects[1]!;
    await capture.take({ kind: "task", text: "One line", project, source });
    server.offline(true);
    expect(await capture.save(open)).toBe("kept");
    await restart();
    server.offline(false);
    await capture.onConnected();
    expect(server.rows.task).toMatchObject([
        { title: "One line", body: { project: 4, content: [link] } },
    ]);
});

test("a task made from a thread is tied to it, also after a wait with no network", async () => {
    const { server, restart } = await setup();
    await capture.refreshProjects();
    const project = capture.get().projects[1]!;
    const thread = { kind: 2, chatId: "c1", rootId: "m1" };
    await capture.take({ kind: "task", text: "One line", project, source, thread });
    server.offline(true);
    expect(await capture.save(open)).toBe("kept");
    await restart();
    server.offline(false);
    await capture.onConnected();
    expect(server.rows.task).toMatchObject([
        { body: { chat_type: 2, chat_id: "c1", thread_id: "m1" } },
    ]);
    // The next one is about nothing.
    await capture.refreshProjects();
    await capture.change({ kind: "task", text: "Another", project });
    expect(await capture.save(open)).toBe("saved");
    expect(server.rows.task![1]!.body).not.toHaveProperty("thread_id");
});

test("what was half written waits behind a message, and comes back after it", async () => {
    const { server, restart } = await setup();
    await capture.change({ kind: "note", text: "Half a note" });
    await capture.take({ kind: "todo", text: words, project: null, source });
    // A second message does not take the place of what the person wrote.
    await capture.take({ kind: "todo", text: "Other", project: null, source });
    expect(await capture.save(open)).toBe("saved");
    expect(server.made()).toEqual(["Other"]);
    expect(capture.get().draft).toMatchObject({ kind: "note", text: "Half a note" });
    expect(capture.get().draft.source).toBeFalsy();

    await capture.take({ kind: "todo", text: words, project: null, source });
    await restart();
    expect(capture.get().draft).toMatchObject({ kind: "note", text: "Half a note" });
});

test("a message the person did not touch goes when the sheet closes; a changed one stays", async () => {
    const { store, restart } = await setup();
    await capture.take({ kind: "todo", text: words, project: null, source });
    capture.end();
    await pass(0);
    expect(capture.get().draft.text).toBe("");
    expect(await store.captureDraft()).toBeNull();

    await capture.change({ text: "Mine" });
    await capture.take({ kind: "todo", text: words, project: null, source });
    await capture.change({ text: "Check it myself" });
    capture.end();
    await restart();
    expect(capture.get().draft).toMatchObject({ text: "Check it myself", source });
    // Emptied by the person: then the one behind it is next.
    await capture.change({ text: "" });
    capture.end();
    expect(capture.get().draft.text).toBe("Mine");
});

test("undo gives the text back with its link, and not mixed with another text", async () => {
    await setup();
    await capture.take({ kind: "todo", text: words, project: null, source });
    await capture.save(open);
    await capture.change({ text: "Typed since" });
    expect(await capture.undo()).toBe(true);
    expect(capture.get().draft).toMatchObject({ text: words, source });
    // Saved once, so it is the person's own: closing the sheet does not lose it.
    capture.end();
    expect(capture.get().draft).toMatchObject({ text: words });
    await capture.change({ text: "" });
    capture.end();
    expect(capture.get().draft).toMatchObject({ text: "Typed since" });
});

test("a message that was refused stays in the sheet when that is closed", async () => {
    const { server, restart } = await setup();
    await capture.take({ kind: "todo", text: words, project: null, source });
    server.next(answersWith(new ApiError("rejected", 403, true, false, true)));
    expect(await capture.save(open)).toBe("limit");
    capture.end();
    await restart();
    expect(capture.get().draft).toMatchObject({ text: words, source });
});

test("choices made for a message are kept, also with its text as it was", async () => {
    const { restart } = await setup();
    await capture.take({ kind: "task", text: words, project: null, source });
    await capture.change({ due: "2026-12-30" });
    capture.end();
    await restart();
    expect(capture.get().draft).toMatchObject({ text: words, due: "2026-12-30" });
});

test("the project of the chat is kept before the list of projects is here", async () => {
    const { server } = await setup();
    const project = { id: 4, name: "Shared" };
    await capture.take({ kind: "task", text: words, project, source });
    expect(capture.get().project).toEqual(project);
    await capture.refreshProjects();
    expect(await capture.save(open)).toBe("saved");
    // Another team's project: the list says whose it is.
    expect(server.rows.task![0]!.body).toMatchObject({ project: 4, team: "t9" });
});

test("a text waiting behind stays when two refused ones are changed", async () => {
    const { server } = await setup();
    const refuse = async (text: string) => {
        await capture.change({ text });
        server.next(answersWith(new ApiError("rejected", 400)));
        await capture.save(closed);
        return capture.get().items.at(-1)!.id;
    };
    const first = await refuse("First");
    const second = await refuse("Second");
    await capture.take({ kind: "todo", text: words, project: null, source });
    await capture.change({ text: "A message, changed" });
    await capture.edit(first);
    await capture.edit(second);
    expect(capture.get().draft.text).toBe("Second\nFirst");
    await capture.change({ text: "" });
    capture.end();
    expect(capture.get().draft).toMatchObject({ text: "A message, changed", source });
});

test("one that the list of to-dos has sent is not sent again, and Undo still works", async () => {
    const { server } = await setup();
    await capture.change({ text: "Buy milk" });
    server.next(answersWith(new ApiError("offline", undefined, false, true)));
    expect(await capture.save(closed)).toBe("kept");
    const [item] = capture.get().items;
    await capture.forget(item!.id, "77");
    expect(capture.get()).toMatchObject({ items: [], notice: { kind: "saved", canUndo: true } });
    const before = server.calls.length;
    await capture.flush();
    expect(server.calls).toHaveLength(before);
    // Of one that is not here nothing happens.
    await capture.forget("other", "78");
    expect(await capture.undo()).toBe(true);
    expect(capture.get().draft.text).toBe("Buy milk");
});

test("the words of a to-do are not mixed with a half-written draft, also when refused", async () => {
    const { server } = await setup();
    await capture.refreshProjects();
    await capture.change({ kind: "note", text: "Private" });
    await capture.take({ kind: "task", text: "Order paper", project: null, source: null });
    server.next(answersWith(new ApiError("not-found", 404, true)));
    expect(await capture.save(open)).toBe("refused");
    expect(capture.get().draft).toMatchObject({
        kind: "task",
        text: "Order paper",
        aside: { kind: "note", text: "Private" },
    });
});
