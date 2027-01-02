import { ApiError } from "@shared/api";
import { compose } from "@shared/compose";
import type { ProjectPage } from "@shared/task-server";

import { nodeDatabase } from "./helpers/node-database";
import { comment, FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";

afterEach(() => {
    stopTasks();
    jest.useRealTimers();
});

const forbidden = () => new ApiError("forbidden", 403, true);
const ids = (rows?: { id: string }[] | null) => rows?.map((row) => row.id);

test("my tasks: only unfinished ones, with the project's name", async () => {
    const server = new FakeTaskServer();
    server.tasks = [
        task(1, { dueDate: "2026-12-24" }),
        task(2, { status: "Closed" }),
        task(3, { assigneeId: "clara" }),
        task(4, { projectId: 77 }),
    ];
    const { tasks } = await testTasks(server);
    expect(tasks.get("mine").status).toBe("loading");
    await tasks.refresh("mine");
    expect(tasks.get("mine").value).toMatchObject([
        { id: "1", projectName: "Kiosk launch", due: "2026-12-24", assignee: { name: "Mika" } },
        { id: "4", projectName: "" },
    ]);
});

test("what was shown before is there at once, also without a server", async () => {
    const server = new FakeTaskServer();
    server.tasks = [task(1)];
    const db = nodeDatabase();
    const first = await testTasks(server, db);
    await first.tasks.refresh("mine");
    server.up = false;
    const { tasks } = await testTasks(server, db);
    await tasks.refresh("mine");
    expect(tasks.get("mine")).toMatchObject({ status: "ready", asOf: expect.any(Number) });
    expect(ids(tasks.get("mine").value)).toEqual(["1"]);
});

test("nothing on the device and no connection: it failed, and another try helps", async () => {
    const server = new FakeTaskServer();
    server.tasks = [task(1)];
    server.up = false;
    const { tasks } = await testTasks(server);
    await tasks.refresh("mine");
    expect(tasks.get("mine").status).toBe("failed");
    server.up = true;
    const again = tasks.retry("mine");
    expect(tasks.get("mine").status).toBe("loading");
    await again;
    expect(tasks.get("mine").status).toBe("ready");
});

describe("a project", () => {
    const setup = async () => {
        const server = new FakeTaskServer();
        server.tasks = [task(1), task(2, { status: "WIP" }), task(3, { status: "Closed" })];
        const made = await testTasks(server);
        await made.tasks.refresh("project:1");
        return { server, ...made, rows: () => made.tasks.get("project:1").value?.rows };
    };

    test("its open tasks and its name", async () => {
        const { tasks, rows } = await setup();
        expect(tasks.get("project:1").value?.name).toBe("Kiosk launch");
        expect(ids(rows())).toEqual(["1", "2"]);
    });

    test("then only what changed is asked for, and what did not stays the same object", async () => {
        const { server, tasks, rows } = await setup();
        const before = rows()!;
        server.change(2, { title: "New title" });
        server.tasks.push(task(5, { changed: server.clock }));
        await tasks.refresh("project:1");
        expect(server.asked("getProjectTasks/").map(({ query }) => query.since)).toEqual([
            undefined,
            "1",
        ]);
        expect(rows()!.map((row) => row.title)).toEqual(["Task 1", "New title", "Task 5"]);
        expect(rows()![0]).toBe(before[0]);
    });

    test("closed and deleted ones go", async () => {
        const { server, tasks, rows } = await setup();
        server.change(1, { status: "Closed" });
        server.change(2, { isDeleted: true });
        await tasks.refresh("project:1");
        expect(rows()).toEqual([]);
        expect(server.asked("getProjectTasks/")).toHaveLength(2);
    });

    test("when the change does not add up, everything comes again", async () => {
        const { server, tasks, rows } = await setup();
        // Gone without a word: moved to another project.
        server.tasks = server.tasks.filter((row) => row.id !== 1);
        await tasks.refresh("project:1");
        expect(ids(rows())).toEqual(["2"]);
        expect(server.asked("getProjectTasks/")).toHaveLength(3);
    });

    test("a closed parent of an open task stays, so that the rule can be applied", async () => {
        const { server, tasks, rows } = await setup();
        server.change(2, { parentTaskId: 3 });
        server.change(3, {});
        await tasks.refresh("project:1");
        expect(ids(rows())?.sort()).toEqual(["1", "2", "3"]);
    });

    test("a shared one is asked for by the team it belongs to", async () => {
        const { server, tasks } = await setup();
        server.tasks.push(task(9, { projectId: 2 }));
        await tasks.refresh("project:2");
        expect(ids(tasks.get("project:2").value?.rows)).toEqual(["9"]);
        expect(server.asked("getProjectTasks/").at(-1)!.query.team_id).toBe("other-team");
    });
});

describe("one task", () => {
    const setup = async () => {
        const server = new FakeTaskServer();
        server.tasks = [
            task(1),
            task(2, { parentTaskId: 1, status: "Closed" }),
            task(3, { parentTaskId: 1 }),
        ];
        server.comments["1"] = [comment(8), comment(9)];
        return { server, ...(await testTasks(server)) };
    };

    test("with its text, sub-tasks and comments, from nothing but its id", async () => {
        const { server, tasks } = await setup();
        server.details["1"] = {
            card: { parent: { taskId: 70, displayId: "KSK-70", title: "Above" } },
            task: {
                links: [{ id: 1, url: "https://example.com", title: "Site" }],
                attachments: [{ name: "a.png", type: "image/png", file_url: "/media/a.png" }],
            },
        };
        await tasks.refresh("task:1");
        expect(tasks.get("task:1").value).toMatchObject({
            task: {
                displayId: "KSK-1",
                status: "Open",
                priority: "Normal",
                projectId: 1,
                projectName: "Kiosk launch",
                parent: { id: "70", title: "Above" },
                body: [{ content: [{ text: "What it is about" }] }],
                links: [{ url: "https://example.com", title: "Site" }],
                files: [{ url: "/media/a.png", name: "a.png", kind: "image" }],
            },
            children: [{ id: "2" }, { id: "3" }],
            done: { closed: 1, total: 2 },
            comments: [
                { id: 8, by: { name: "Clara Jensen" }, at: Date.UTC(2026, 11, 24, 8, 30, 0, 123) },
                { id: 9 },
            ],
        });
    });

    test("a milestone also has the tasks that do not hang under its row", async () => {
        const { server, tasks } = await setup();
        server.tasks.push(
            task(10, { isMilestone: true, milestoneId: 5 }),
            task(11, { milestoneId: 5 }),
            task(12, { milestoneId: 5, parentTaskId: 10 }),
            task(13, { milestoneId: 5, parentTaskId: 11 })
        );
        server.details["10"] = {
            card: {
                milestoneId: 5,
                status: "WIP",
                assignees: [{ userName: "Mika" }, { userName: "Clara" }],
                progress: { total: 3, closed: 1 },
            },
        };
        await tasks.refresh("task:10");
        const { value } = tasks.get("task:10");
        expect(value).toMatchObject({
            task: { isMilestone: true, status: "WIP", assignees: ["Mika", "Clara"] },
            done: { closed: 1, total: 3 },
        });
        expect(ids(value?.children)).toEqual(["12", "11"]);
    });

    test("someone who only has the task sees it without what belongs to the project", async () => {
        const { server, tasks } = await setup();
        server.refuse.set("childTasks/", forbidden());
        server.refuse.set("statuses/", forbidden());
        await tasks.refresh("task:1");
        expect(tasks.get("task:1")).toMatchObject({
            status: "ready",
            value: { children: [], statuses: [], comments: [{ id: 8 }, { id: 9 }] },
        });
    });

    test("one that was deleted is gone, from the device too", async () => {
        const { server, tasks, store } = await setup();
        await tasks.refresh("task:1");
        expect(await store.taskPage("task:1")).not.toBeNull();
        server.change(1, { isDeleted: true });
        await tasks.refresh("task:1");
        expect(tasks.get("task:1")).toMatchObject({ status: "gone", value: null });
        expect(await store.taskPage("task:1")).toBeNull();
    });

    test("a proxy's 404 or a broken server takes nothing away", async () => {
        const { server, tasks } = await setup();
        await tasks.refresh("task:1");
        for (const error of [new ApiError("not-found", 404), new ApiError("server", 500)]) {
            server.refuse.set("comment/", error);
            await tasks.refresh("task:1");
            expect(tasks.get("task:1").status).toBe("ready");
        }
    });
});

test("only the latest opened tasks stay on the device, and every list", async () => {
    const { store } = await testTasks(null);
    await store.putTaskPage("mine", 1, []);
    for (let at = 1; at <= 5; at += 1) {
        await store.putTaskPage(`task:${at}`, at, at, { like: "task:", count: 3 });
    }
    const kept = await Promise.all(
        ["mine", "task:1", "task:2", "task:3", "task:5"].map((key) => store.taskPage(key))
    );
    expect(kept.map((page) => page?.value)).toEqual([[], undefined, undefined, 3, 5]);
});

test("a search finds finished tasks too, page by page", async () => {
    const server = new FakeTaskServer();
    server.tasks = Array.from({ length: 60 }, (_, index) =>
        task(index + 1, { status: index % 2 ? "Closed" : "Open", projectId: index < 55 ? 1 : 2 })
    );
    const { tasks } = await testTasks(server);
    const first = await tasks.search("task", { projectId: 1 });
    expect([first.rows.length, first.more]).toEqual([50, true]);
    const rest = await tasks.search("task", { projectId: 1, offset: 50 });
    expect([rest.rows.length, rest.more]).toEqual([5, false]);
    const closed = await tasks.search("", { projectId: 1, statuses: ["Closed", "Rejected"] });
    expect(new Set(closed.rows.map((row) => row.status))).toEqual(new Set(["Closed"]));
});

test("a change made while a search is on its way is in its answer", async () => {
    const server = new FakeTaskServer();
    server.tasks = [task(1), task(2)];
    const { tasks } = await testTasks(server);
    let answer = () => {};
    server.gate = new Promise((resolve) => (answer = resolve));
    const search = tasks.search("task");
    await tasks.change("1", { status: { status: "Closed", customStatus: null } });
    answer();
    expect((await search).rows.map(({ id, status }) => [id, status])).toEqual(
        expect.arrayContaining([
            ["1", "Closed"],
            ["2", "Open"],
        ])
    );
});

describe("while it is on a screen", () => {
    const setup = async () => {
        jest.useFakeTimers();
        const server = new FakeTaskServer();
        server.tasks = [task(1), task(2)];
        const made = await testTasks(server);
        const count = () => server.asked("cards/").length;
        const leave = made.tasks.watch("task:1");
        await jest.advanceTimersByTimeAsync(10);
        expect(count()).toBe(1);
        return { server, count, leave, ...made };
    };
    const card = (taskId: number) => ({ channelKind: 3, isThreadReply: false, taskId });

    test("several events are one new answer", async () => {
        const { tasks, count } = await setup();
        tasks.onEvent("message.updated", card(1));
        tasks.onEvent("message.updated", card(1));
        tasks.onEvent("activity.created", { meta: { taskId: 1 } });
        await jest.advanceTimersByTimeAsync(1_500);
        expect(count()).toBe(2);
    });

    test("a comment is a reply in the project's chat", async () => {
        const { tasks, count } = await setup();
        tasks.onEvent("message.created", { channelKind: 3, isThreadReply: true });
        await jest.advanceTimersByTimeAsync(1_500);
        expect(count()).toBe(2);
    });

    test("a comment that no event tells of comes a little later", async () => {
        const { server, tasks, count, store } = await setup();
        server.comments["1"] = [comment(8)];
        await jest.advanceTimersByTimeAsync(20_100);
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }]);
        expect(await store.taskPage("task:1")).toMatchObject({ value: { comments: [{ id: 8 }] } });
        // Only the comments were asked for.
        expect(count()).toBe(1);
    });

    const comments = (server: FakeTaskServer) => server.asked("comment/").length;
    const features = { taskComments: true };
    const changed = (taskId: number) => ({
        projectId: 1,
        taskId,
        commentId: 8,
        action: "created",
    });

    test("a server that tells of comments is not asked every so often", async () => {
        const { server, tasks } = await setup();
        tasks.onEvent("server.features", features);
        await tasks.onConnected();
        const before = comments(server);
        await jest.advanceTimersByTimeAsync(120_000);
        expect(comments(server)).toBe(before);
    });

    test("a comment it tells of is asked for at once, and only the comments", async () => {
        const { server, tasks, count, store } = await setup();
        tasks.onEvent("server.features", features);
        const before = count();
        server.comments["1"] = [comment(8)];
        tasks.onEvent("task.comment_changed", changed(1));
        await jest.advanceTimersByTimeAsync(10);
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }]);
        expect(await store.taskPage("task:1")).toMatchObject({ value: { comments: [{ id: 8 }] } });
        expect(count()).toBe(before);
    });

    test("one that changes while they are on their way is asked for once more", async () => {
        const { server, tasks } = await setup();
        tasks.onEvent("server.features", features);
        let release = () => {};
        server.gate = new Promise((resolve) => (release = resolve));
        const before = comments(server);
        tasks.onEvent("task.comment_changed", changed(1));
        tasks.onEvent("task.comment_changed", changed(1));
        tasks.onEvent("task.comment_changed", changed(1));
        server.gate = null;
        release();
        await jest.advanceTimersByTimeAsync(10);
        expect(comments(server)).toBe(before + 2);
    });

    test("a comment of another task, or of one that was left, asks for nothing", async () => {
        const { server, tasks, leave } = await setup();
        tasks.onEvent("server.features", features);
        const before = comments(server);
        tasks.onEvent("task.comment_changed", changed(2));
        leave();
        tasks.onEvent("task.comment_changed", changed(1));
        await jest.advanceTimersByTimeAsync(1_500);
        expect(comments(server)).toBe(before);
    });

    test("comments that could not be taken come with the page a little later", async () => {
        const { server, tasks, count } = await setup();
        tasks.onEvent("server.features", features);
        server.refuse.set("comment/", new ApiError("server", 503));
        const before = count();
        tasks.onEvent("task.comment_changed", changed(1));
        await jest.advanceTimersByTimeAsync(10);
        server.refuse.clear();
        server.comments["1"] = [comment(8)];
        await jest.advanceTimersByTimeAsync(1_500);
        expect(count()).toBe(before + 1);
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }]);
    });

    test("told late, what changed before is asked for once", async () => {
        const { server, tasks } = await setup();
        await tasks.onConnected();
        server.comments["1"] = [comment(8)];
        tasks.onEvent("server.features", features);
        await jest.advanceTimersByTimeAsync(10);
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }]);
    });

    test("without the connection it asks again, and on the next one once", async () => {
        const { server, tasks } = await setup();
        tasks.onEvent("server.features", features);
        await tasks.onConnected();
        tasks.onDropped();
        server.comments["1"] = [comment(8)];
        await jest.advanceTimersByTimeAsync(20_100);
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }]);
        server.comments["1"] = [comment(8), comment(9)];
        tasks.onEvent("server.features", features);
        await tasks.onConnected();
        expect(tasks.get("task:1").value?.comments).toMatchObject([{ id: 8 }, { id: 9 }]);
        const before = comments(server);
        await jest.advanceTimersByTimeAsync(60_000);
        expect(comments(server)).toBe(before);
    });

    test("nobody asks for comments of a task that was left", async () => {
        const { server, leave } = await setup();
        leave();
        await jest.advanceTimersByTimeAsync(60_000);
        expect(server.asked("comment/")).toHaveLength(1);
    });

    test("a part of an open task, or what blocks it, brings a new answer", async () => {
        const { server, tasks, count } = await setup();
        server.tasks.push(task(3, { parentTaskId: 1 }));
        server.details["1"] = {
            blockers: [{ otherTaskId: 4, title: "First", effectiveStatus: "Open" }],
        };
        await tasks.refresh("task:1");
        for (const [id, asked] of [
            [3, 3],
            [4, 4],
            [5, 4],
        ] as const) {
            tasks.onEvent("message.updated", card(id));
            await jest.advanceTimersByTimeAsync(1_500);
            expect(count()).toBe(asked);
        }
    });

    test("other tasks and other chats do not matter", async () => {
        const { tasks, count } = await setup();
        tasks.onEvent("message.updated", card(2));
        tasks.onEvent("message.created", { channelKind: 1, isThreadReply: true });
        tasks.onEvent("activity.created", { meta: {} });
        tasks.onEvent("presence", null);
        await jest.advanceTimersByTimeAsync(1_500);
        expect(count()).toBe(1);
    });

    test("nothing is asked for a screen that was left", async () => {
        const { tasks, count, leave } = await setup();
        leave();
        leave();
        tasks.onEvent("message.updated", card(1));
        await jest.advanceTimersByTimeAsync(1_500);
        await tasks.onConnected();
        expect(count()).toBe(1);
    });

    test("a broken server is asked again, each time later", async () => {
        const { server, tasks, count } = await setup();
        server.refuse.set("cards/", new ApiError("server", 503));
        await tasks.refresh("task:1");
        const before = count();
        await jest.advanceTimersByTimeAsync(5_100);
        expect(count()).toBe(before + 1);
        await jest.advanceTimersByTimeAsync(5_100);
        expect(count()).toBe(before + 1);
        server.refuse.clear();
        await jest.advanceTimersByTimeAsync(5_100);
        expect(count()).toBe(before + 2);
        expect(tasks.get("task:1").status).toBe("ready");
    });

    test("a change during an answer brings another one", async () => {
        const { server, tasks, count } = await setup();
        let release = () => {};
        server.gate = new Promise((resolve) => (release = resolve));
        const first = tasks.refresh("task:1");
        await jest.advanceTimersByTimeAsync(10);
        server.change(1, { title: "Newer" });
        void tasks.refresh("task:1");
        release();
        await first;
        expect(count()).toBe(3);
        expect(tasks.get("task:1").value?.task.title).toBe("Newer");
    });

    test("without a connection it says so, and coming back asks again", async () => {
        const { tasks, count } = await setup();
        tasks.onOffline();
        expect(tasks.isOffline()).toBe(true);
        await tasks.onConnected();
        expect(tasks.isOffline()).toBe(false);
        expect(count()).toBe(2);
    });
});

describe("what the server says in parts", () => {
    const setup = async () => {
        const server = new FakeTaskServer();
        server.tasks = [task(1)];
        return { server, ...(await testTasks(server)) };
    };

    test("a task of another team opens with what its card says", async () => {
        const { server, tasks } = await setup();
        server.refuse.set("getTask/", new ApiError("rejected", 400));
        await tasks.refresh("task:1");
        expect(tasks.get("task:1")).toMatchObject({
            status: "ready",
            value: { task: { title: "Task 1", body: [{ content: "The start of it" }] } },
        });
    });

    test("all that block it, and how many more work on it than are named", async () => {
        const { server, tasks } = await setup();
        const blocker = (id: number, effectiveStatus = "Open") => ({
            otherTaskId: id,
            displayId: `KSK-${id}`,
            title: `Task ${id}`,
            effectiveStatus,
        });
        server.details["1"] = {
            card: {
                blockedBy: [{ taskId: 2, title: "Task 2" }],
                blockedByCount: 3,
                assignees: [{ userName: "Mika" }],
                assigneeCount: 4,
            },
            blockers: [blocker(2), blocker(3, "WIP"), blocker(4, "Closed"), blocker(5)],
        };
        await tasks.refresh("task:1");
        const shown = tasks.get("task:1").value?.task;
        expect(ids(shown?.blockedBy)).toEqual(["2", "3", "5"]);
        expect(shown).toMatchObject({ assignees: ["Mika"], moreAssignees: 3 });
    });

    test("a milestone lists its finished tasks too, however many there are", async () => {
        const { server, tasks } = await setup();
        server.tasks = [
            task(10, { isMilestone: true, milestoneId: 5 }),
            ...Array.from({ length: 70 }, (_, index) =>
                task(100 + index, { milestoneId: 5, status: index % 2 ? "Closed" : "Open" })
            ),
        ];
        server.details["10"] = { card: { milestoneId: 5 } };
        await tasks.refresh("task:10");
        expect(tasks.get("task:10").value?.children).toHaveLength(70);
    });
});

test("nothing stays on the device of a project that the person has left", async () => {
    const server = new FakeTaskServer();
    server.tasks = [task(1), task(2, { projectId: 2 })];
    const db = nodeDatabase();
    const { tasks, store } = await testTasks(server, db);
    for (const key of ["projects", "project:1", "project:2", "task:1", "task:2"] as const) {
        await tasks.refresh(key);
    }
    server.projects = server.projects.slice(0, 1);
    // None of them is on a screen now.
    tasks.onEvent("membership.removed", {});
    await tasks.refresh("mine");
    expect(await store.taskPage("project:2")).toBeNull();
    expect(await store.taskPage("task:2")).toBeNull();
    expect(await store.taskPage("project:1")).not.toBeNull();
    expect(await store.taskPage("task:1")).not.toBeNull();
    server.up = false;
    await tasks.refresh("task:2");
    expect(tasks.get("task:2").value).toBeNull();
});

describe("changing a task", () => {
    const TASK = "/api/v2/task/";
    const setup = async () => {
        const server = new FakeTaskServer();
        server.tasks = [task(1), task(2, { parentTaskId: 1 })];
        const made = await testTasks(server);
        for (const key of ["mine", "project:1", "task:1"] as const) await made.tasks.refresh(key);
        return { server, ...made };
    };
    const hold = (server: FakeTaskServer) => {
        let release = () => {};
        server.slow = new Promise((resolve) => (release = resolve));
        return () => release();
    };

    test("is seen at once wherever the task is, and only what changed is sent", async () => {
        const { server, tasks } = await setup();
        const release = hold(server);
        const saved = tasks.change("1", { status: { status: "WIP", customStatus: null } });
        expect(tasks.get("task:1").value?.task.status).toBe("WIP");
        expect(tasks.get("mine").value?.[0]?.status).toBe("WIP");
        expect(tasks.get("project:1").value?.rows.find((row) => row.id === "1")?.status).toBe(
            "WIP"
        );
        release();
        await saved;
        expect(server.written).toEqual([{ path: TASK, body: { task_id: 1, status: "WIP" } }]);
    });

    test("every field, in the words of the server", async () => {
        const { server, tasks } = await setup();
        await tasks.change("1", { status: { status: "Open", customStatus: 7 } });
        await tasks.change("1", { priority: "High" });
        await tasks.change("1", { due: "2027-01-08" });
        await tasks.change("1", { due: null });
        await tasks.change("1", { assignee: { userId: "ben", name: "Ben" } });
        expect(server.written.map(({ body }) => body)).toEqual([
            { task_id: 1, status: "Open", custom_status: 7 },
            { task_id: 1, priority: "High" },
            { task_id: 1, due_date: "2027-01-08" },
            { task_id: 1, due_date: null },
            { task_id: 1, assignee: "ben" },
        ]);
    });

    test("finished ones and those of others leave my tasks", async () => {
        const { tasks } = await setup();
        await tasks.change("1", { assignee: { userId: "ben", name: "Ben" } });
        expect(ids(tasks.get("mine").value)).toEqual(["2"]);
        await tasks.change("2", { status: { status: "Closed", customStatus: null } });
        expect(tasks.get("mine").value).toEqual([]);
        expect(tasks.get("task:1").value?.children[0]?.status).toBe("Closed");
    });

    test("what was not saved is taken back, and the caller hears why", async () => {
        const { server, tasks } = await setup();
        server.refuse.set(`write ${TASK}`, forbidden());
        await expect(tasks.change("1", { priority: "High" })).rejects.toMatchObject({
            kind: "forbidden",
        });
        expect(tasks.get("task:1").value?.task.priority).toBe("Normal");
        expect(tasks.get("mine").value?.[0]?.priority).toBe("Normal");
    });

    test("an answer from before the change does not take it back", async () => {
        const { server, tasks } = await setup();
        let release = () => {};
        server.gate = new Promise((resolve) => (release = resolve));
        const asked = tasks.refresh("task:1");
        await new Promise((done) => setTimeout(done, 5));
        const saved = tasks.change("1", { priority: "High" });
        await saved;
        release();
        await asked;
        expect(tasks.get("task:1").value?.task.priority).toBe("High");
    });

    test("two quick choices arrive one after the other: the last one stays", async () => {
        const { server, tasks } = await setup();
        const release = hold(server);
        const first = tasks.change("1", { priority: "High" });
        const second = tasks.change("1", { priority: "Low" });
        await new Promise((done) => setTimeout(done, 5));
        expect(server.written).toHaveLength(1);
        release();
        await Promise.all([first, second]);
        expect(server.written.map(({ body }) => body.priority)).toEqual(["High", "Low"]);
        expect(tasks.get("task:1").value?.task.priority).toBe("Low");
    });

    test("a no takes a choice back from a list that was loaded meanwhile, on the device too", async () => {
        const { server, tasks, store } = await setup();
        server.refuse.set(`write ${TASK}`, forbidden());
        const release = hold(server);
        const saved = tasks.change("1", { priority: "Low" });
        await tasks.refresh("project:1");
        const priority = (rows?: { id: string; priority: string | null }[]) =>
            rows?.find((row) => row.id === "1")?.priority;
        expect(priority(tasks.get("project:1").value?.rows)).toBe("Low");
        const kept = async () =>
            priority(((await store.taskPage("project:1"))?.value as ProjectPage).rows);
        expect(await kept()).toBe("Normal");
        release();
        await expect(saved).rejects.toMatchObject({ kind: "forbidden" });
        expect(priority(tasks.get("project:1").value?.rows)).toBe("Normal");
        expect(await kept()).toBe("Normal");
    });

    test("two that are both refused leave what was there before", async () => {
        const { server, tasks } = await setup();
        server.refuse.set(`write ${TASK}`, forbidden());
        const both = [
            tasks.change("1", { priority: "High" }),
            tasks.change("1", { priority: "Low" }),
        ];
        expect(tasks.get("task:1").value?.task.priority).toBe("Low");
        await Promise.allSettled(both);
        expect(tasks.get("task:1").value?.task.priority).toBe("Normal");
    });

    test("what was saved is on the device, also for lists that are not on a screen", async () => {
        const { tasks, store } = await setup();
        await tasks.change("1", { priority: "High" });
        await new Promise((done) => setTimeout(done, 5));
        const { rows } = (await store.taskPage("project:1"))!.value as ProjectPage;
        expect(rows.find((row) => row.id === "1")?.priority).toBe("High");
    });

    test("without a connection nothing is changed", async () => {
        const { server, tasks } = await setup();
        tasks.onOffline();
        await expect(tasks.change("1", { priority: "High" })).rejects.toMatchObject({
            kind: "offline",
        });
        expect(tasks.get("task:1").value?.task.priority).toBe("Normal");
        expect(server.written).toEqual([]);
        expect(await tasks.people(1)).toBeNull();
    });
});

describe("writing a comment", () => {
    const setup = async () => {
        const server = new FakeTaskServer();
        server.tasks = [task(1)];
        server.comments["1"] = [comment(8)];
        const made = await testTasks(server);
        await made.tasks.refresh("task:1");
        const count = () => made.tasks.get("task:1").value?.comments.length;
        return { server, count, ...made };
    };
    const hello = () => compose("Hello")!.body;

    test("it is there afterwards", async () => {
        const { tasks, count } = await setup();
        await tasks.comment("1", hello());
        await tasks.refresh("task:1");
        expect(count()).toBe(2);
    });

    test("it counts as sent as soon as Genos has it", async () => {
        const { server, tasks } = await setup();
        server.refuse.set("cards/", new ApiError("server", 503));
        await expect(tasks.comment("1", hello())).resolves.toBeUndefined();
    });

    test("sent twice while it is on its way, it is there once", async () => {
        const { server, tasks } = await setup();
        await Promise.all([tasks.comment("1", hello()), tasks.comment("1", hello())]);
        expect(server.written).toHaveLength(1);
    });

    test("an old one with the same words is not taken for the new one", async () => {
        const { server, tasks } = await setup();
        // Written on the web after this device last asked.
        server.comments["1"]!.push(
            comment(9, { senderId: "me", senderName: "Mika", commentBody: hello() })
        );
        server.refuse.set("write /api/v2/task/comment/", new ApiError("server", 502));
        await expect(tasks.comment("1", hello())).rejects.toMatchObject({ kind: "server" });
    });

    test("one whose answer was lost is found, and is not an error", async () => {
        const { server, tasks, count } = await setup();
        server.lose = true;
        await tasks.comment("1", hello());
        await tasks.refresh("task:1");
        expect(count()).toBe(2);
        expect(server.written).toHaveLength(1);
    });

    test("sent again after no answer at all, it is there only once", async () => {
        const { server, tasks, count } = await setup();
        server.lose = true;
        const release = (() => {
            let go = () => {};
            server.slow = new Promise((resolve) => (go = resolve));
            return () => go();
        })();
        const sent = tasks.comment("1", hello());
        await new Promise((done) => setTimeout(done, 5));
        server.refuse.set("comment/", new ApiError("offline"));
        release();
        await expect(sent).rejects.toMatchObject({ kind: "offline" });
        server.lose = false;
        server.refuse.clear();
        await tasks.comment("1", hello());
        await tasks.refresh("task:1");
        expect(server.written).toHaveLength(1);
        expect(count()).toBe(2);
        // The same words on purpose are a new one.
        await tasks.comment("1", hello());
        await tasks.refresh("task:1");
        expect(server.written).toHaveLength(2);
        expect(count()).toBe(3);
    });

    test("one written outside the screens is sent with its id", async () => {
        const { server, tasks } = await setup();
        await tasks.commentOnce("1", hello(), "c1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e");
        expect(server.written).toHaveLength(1);
        expect(server.written[0]!.body).toMatchObject({
            task_id: 1,
            correlation_id: "c1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e",
        });
    });

    test("a no from the server is not asked twice", async () => {
        const { server, tasks, count } = await setup();
        server.refuse.set("write /api/v2/task/comment/", forbidden());
        await expect(tasks.comment("1", hello())).rejects.toMatchObject({ kind: "forbidden" });
        expect(count()).toBe(1);
    });
});

test("the list of projects says how much is open and late in each, when the server can", async () => {
    const server = new FakeTaskServer();
    const { tasks } = await testTasks(server);
    server.counts = [{ projectId: server.projects[0]!.projectId, open: 5, late: 1 }];
    await tasks.refresh("projects");
    expect(tasks.get("projects").value?.[0]).toMatchObject({ open: 5, late: 1 });
});

test("with an older server the projects are listed without the counts", async () => {
    const server = new FakeTaskServer();
    server.counts = null;
    const { tasks } = await testTasks(server);
    await tasks.refresh("projects");
    expect(tasks.get("projects").value?.length).toBeGreaterThan(0);
    expect(tasks.get("projects").value?.[0]).not.toHaveProperty("open");
});
