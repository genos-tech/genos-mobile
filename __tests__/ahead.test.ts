/** @jest-environment node */
/** What is fetched before it is first opened: with the app's own sync and database code. */
import { createStore, migrate } from "@/features/offline/store";
import { createAhead, MOST_CHATS, MOST_NOTE_PICTURES, MOST_PICTURES } from "@shared/ahead";
import { type Api, ApiError } from "@shared/api";
import { createRoom } from "@shared/room";
import { createSync } from "@shared/sync";
import { createTaskServer } from "@shared/task-server";
import { createTasks } from "@shared/tasks";

import { nodeDatabase } from "./helpers/node-database";
import { FakeTaskServer, task } from "./helpers/tasks";

const TIME = "2026-12-01T10:00:00.000Z";
const message = (channelId: string) => ({
    id: `${channelId}-m1`,
    channelId,
    seq: 1,
    sender: { userId: "ben" },
    body: [],
    bodyText: "hello",
    isThreadReply: false,
    tsSent: TIME,
    tsUpdated: TIME,
    deletedAt: null,
});

async function setup(ids: string[]) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const asked: string[] = [];
    const server = { down: new Set<string>(), refused: new Set<string>() };
    const api = {
        get: async (path: string) => {
            const [, channelId = "", timeline] = /channels\/([^/]+)\/(\w+)\/$/.exec(path) ?? [];
            asked.push(`${channelId}/${timeline}`);
            if (server.down.has(channelId)) throw new ApiError("offline");
            if (server.refused.has(channelId)) throw new ApiError("not-found", 404, true);
            const messages = timeline === "messages" ? [message(channelId)] : [];
            return { server_time: TIME, data: { messages } };
        },
    } as unknown as Api;
    const sync = createSync({
        store,
        api,
        send: async () => null,
        userId: "me",
        newId: () => "n",
    });
    const ahead = createAhead({
        chats: () => ids.map((id) => ({ id })),
        store,
        catchUp: sync.catchUp,
    });
    return { store, sync, ahead, api, asked, server };
}

test("chats that are not on the device are fetched in the order of the list", async () => {
    const { store, sync, ahead, api, asked } = await setup(["c1", "c2", "c3"]);
    await sync.catchUp("c2");
    asked.length = 0;

    await ahead.run();

    expect(asked).toEqual(["c1/messages", "c1/threads", "c3/messages", "c3/threads"]);
    // Opened for the first time, it is there before the server answers.
    const room = createRoom({
        channelId: "c3",
        store,
        api,
        catchUp: () => new Promise(() => {}),
        userId: "me",
        unread: null,
    });
    void room.open();
    await new Promise((done) => setTimeout(done, 20));
    expect(room.get()).toMatchObject({ status: "ready", messages: [{ id: "c3-m1" }] });
    room.close();

    asked.length = 0;
    await ahead.run();
    expect(asked).toEqual([]);
});

test("only the first ones of a long list are fetched", async () => {
    const ids = Array.from({ length: MOST_CHATS + 5 }, (_, i) => `c${i}`);
    const { ahead, asked } = await setup(ids);
    await ahead.run();
    expect(asked).toHaveLength(MOST_CHATS * 2);
});

test("without a way to the server it gives up, and goes on the next time", async () => {
    const ids = ["c1", "c2", "c3", "c4", "c5"];
    const { ahead, asked, server } = await setup(ids);
    ids.forEach((id) => server.down.add(id));
    await ahead.run();
    expect(asked).toEqual(["c1/messages", "c2/messages", "c3/messages"]);

    server.down.clear();
    server.down.add("c1");
    asked.length = 0;
    await ahead.run();
    // One that fails does not hold up those after it.
    expect(asked).toContain("c5/threads");
});

test("a chat that is not this person's leaves nothing", async () => {
    const { ahead, store, server } = await setup(["c1", "c2"]);
    server.refused.add("c1");
    await ahead.run();
    expect(await store.messages("c1")).toEqual([]);
    expect(await store.messages("c2")).toHaveLength(1);
});

test("after a sign-out nothing more is asked for", async () => {
    const { ahead, asked } = await setup(["c1", "c2"]);
    const run = ahead.run();
    ahead.stop();
    await run;
    expect(asked.length).toBeLessThanOrEqual(2);
});

async function taskSetup() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const server = new FakeTaskServer();
    server.tasks = [task(1), task(2, { projectId: 2 }), task(3, { assigneeId: "ben" })];
    const from = createTaskServer(server.api, "t", "me");
    const clock = { now: 1_000_000 };
    const ahead = createAhead({
        chats: () => [],
        store,
        catchUp: async () => true,
        tasks: from,
        now: () => clock.now,
    });
    return { store, server, ahead, from, clock };
}

test("tasks, their projects and their own tasks are on the device before a screen asks", async () => {
    const { store, server, ahead, from } = await taskSetup();
    await ahead.run();

    // What the screens show, with the server gone.
    server.up = false;
    const tasks = createTasks({ store, server: from });
    for (const key of [
        "mine",
        "projects",
        "project:1",
        "project:2",
        "task:1",
        "task:2",
    ] as const) {
        await tasks.refresh(key);
        expect([key, tasks.get(key).status]).toEqual([key, "ready"]);
    }
    expect(tasks.get("mine").value!.map((row) => row.id)).toEqual(["1", "2"]);
    // Not the task of somebody else.
    expect(await store.taskPage("task:3")).toBeNull();
    tasks.stop();
});

test("what is here is not asked for again, and the lists not so soon", async () => {
    const { server, ahead, clock } = await taskSetup();
    await ahead.run();
    server.calls = [];

    await ahead.run();
    expect(server.calls).toEqual([]);

    // Later the lists are asked for again, and only the page of a task that is new.
    clock.now += 11 * 60_000;
    server.tasks.push(task(4));
    await ahead.run();
    const ids = server.asked("/api/v3/tasks/cards/").map((call) => call.query.ids);
    expect(ids).toEqual(["4"]);
    expect(server.asked("/api/v2/task/getProjectTasks/")).toEqual([]);
});

test("nothing stays of a project the person left", async () => {
    const { store, server, ahead, clock } = await taskSetup();
    await ahead.run();
    server.projects = server.projects.filter((one) => one.projectId !== 2);
    server.tasks = server.tasks.filter((row) => row.projectId !== 2);
    clock.now += 11 * 60_000;

    await ahead.run();

    expect(await store.taskPage("project:2")).toBeNull();
    expect(await store.taskPage("task:2")).toBeNull();
    expect(await store.taskPage("task:1")).not.toBeNull();
});

test("a task that does not come does not hold up the next, and a dead server ends it", async () => {
    const { store, server, ahead } = await taskSetup();
    server.tasks = [1, 2, 3, 4, 5, 6].map((id) => task(id));
    server.refuse.set("/api/v3/tasks/cards/", new ApiError("server", 500));
    await ahead.run();
    expect(server.asked("/api/v3/tasks/cards/")).toHaveLength(3);
    expect(await store.taskPage("task:1")).toBeNull();
});

const picture = (name: string) => ({ type: "image", props: { url: `/media/${name}.png` } });

async function withPictures(bodies: Record<string, unknown[][]>) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    for (const [channelId, messages] of Object.entries(bodies)) {
        await store.applyDelta(channelId, "main", {
            server_time: TIME,
            data: {
                messages: messages.map((body, n) => ({
                    ...message(channelId),
                    id: `${channelId}-${String(n).padStart(3, "0")}`,
                    body,
                })),
            },
        } as never);
        await store.applyDelta(channelId, "threads", {
            server_time: TIME,
            data: { messages: [] },
        } as never);
    }
    const fetched: string[] = [];
    const server = { there: true };
    const ahead = createAhead({
        chats: () => Object.keys(bodies).map((id) => ({ id })),
        store,
        catchUp: async () => true,
        pictures: async (address) => {
            fetched.push(address);
            return server.there;
        },
    });
    return { ahead, fetched, server };
}

test("the pictures at the end of the chats are fetched, the newest first", async () => {
    const { ahead, fetched } = await withPictures({
        c1: [
            [picture("old")],
            [{ type: "video", props: { url: "/media/v.mp4" } }, picture("new")],
        ],
        c2: [[picture("other")]],
    });
    await ahead.run();
    expect(fetched).toEqual(["/media/new.png", "/media/old.png", "/media/other.png"]);
});

test("only so many pictures, and none after three that did not come", async () => {
    const many = Array.from({ length: 30 }, (_, n) => [picture(`a${n}`), picture(`b${n}`)]);
    const { ahead, fetched, server } = await withPictures({ c1: many, c2: many });
    await ahead.run();
    expect(fetched).toHaveLength(MOST_PICTURES);

    fetched.length = 0;
    server.there = false;
    await ahead.run();
    expect(fetched).toHaveLength(3);
});

test("a list that a screen changed while it was on its way is left as the screen has it", async () => {
    const { store, server, ahead } = await taskSetup();
    let go = () => {};
    server.gate = new Promise<void>((done) => (go = done));
    const run = ahead.run();
    await new Promise((done) => setTimeout(done, 20));
    await store.putTaskPage("mine", 5, []);
    go();
    await run;
    expect(await store.taskPage("mine")).toEqual({ at: 5, value: [] });
});

test("tasks that the server no longer gives do not stop the others", async () => {
    const { store, server, ahead } = await taskSetup();
    server.tasks = [1, 2, 3, 4, 5].map((id) => task(id));
    server.refuse.set("/api/v3/tasks/cards/", new ApiError("not-found", 404, true));
    await ahead.run();
    expect(server.asked("/api/v3/tasks/cards/")).toHaveLength(5);
    expect(await store.taskPage("task:1")).toBeNull();
});

test("the pictures of stored notes follow those of the chats", async () => {
    const db = nodeDatabase();
    await migrate(db);
    const fetched: string[] = [];
    const noted = Array.from({ length: 40 }, (_, n) => `/media/n${n}.png`);
    const ahead = createAhead({
        chats: () => [],
        store: createStore(db),
        catchUp: async () => true,
        notes: async () => noted,
        pictures: async (address) => {
            fetched.push(address);
            return true;
        },
    });
    await ahead.run();
    expect(fetched).toEqual(noted.slice(0, MOST_NOTE_PICTURES));
    expect(fetched).toHaveLength(30);
});

test("the counts the projects list was given stay through a later refresh", async () => {
    const { store, server, ahead, clock } = await taskSetup();
    await ahead.run();
    const kept = async () => (await store.taskPage("projects"))!.value as { open?: number }[];
    await store.putTaskPage(
        "projects",
        clock.now,
        (await kept()).map((project) => ({ ...project, open: 5, late: 1 }))
    );
    server.calls = [];
    clock.now += 11 * 60_000;

    await ahead.run();

    expect((await kept()).map((project) => project.open)).toEqual([5, 5]);
    // The list of projects asks for them; the refresh behind the screens does not.
    expect(server.asked("/api/v2/project/task-counts/")).toEqual([]);
});
