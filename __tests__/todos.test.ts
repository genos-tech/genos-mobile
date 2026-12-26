/** The to-dos against a server that keeps genos-api's rules, with the real store. */
import { ApiError } from "@shared/api";
import type { Captured } from "@shared/capture";

import { FakeTodoServer, lost, NOW, stopTodos, testTodos, TODAY } from "./helpers/todos";

const HOUR = 3_600_000;

afterEach(() => {
    stopTodos();
    jest.useRealTimers();
});

const seen = (todos: { get(): { todos: { title: string; done: boolean }[] } }) =>
    todos.get().todos.map(({ title, done }) => `${done ? "x" : "o"} ${title}`);

const captured = (text: string, over: Partial<Captured> = {}): Captured => ({
    id: "cap-1",
    kind: "todo",
    text,
    day: TODAY,
    remindAt: null,
    project: null,
    person: null,
    due: null,
    createdAt: NOW,
    triedAt: null,
    refusals: 0,
    stopped: null,
    ...over,
});

describe("the list", () => {
    test("comes from the device at once, and without a connection says from when it is", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Send the price list", {
            categoryId: 3,
            via: { kind: "oauth", app: "claude" },
        });
        server.tags = [{ categoryId: 3, name: "Sales", color: "#3b82f6" }];
        server.reminders.set(row.itemId, NOW + HOUR);
        const first = await testTodos(server);
        expect(first.todos.get().status).toBe("loading");
        await first.todos.onConnected();
        first.todos.stop();

        server.up = false;
        const { todos } = await testTodos(server, { on: first.db });
        todos.onOffline();
        expect(todos.get()).toMatchObject({ status: "ready", asOf: NOW, offline: true });
        expect(todos.get().tags).toEqual([{ id: 3, name: "Sales", color: "#3b82f6" }]);
        expect(todos.get().todos).toEqual([
            expect.objectContaining({
                title: "Send the price list",
                day: TODAY,
                tagId: 3,
                app: "claude",
                remindAt: NOW + HOUR,
                waits: false,
            }),
        ]);
    });

    test("fails only when there is nothing to show", async () => {
        const server = new FakeTodoServer();
        server.up = false;
        const { todos } = await testTodos(server);
        await todos.refresh();
        expect(todos.get().status).toBe("failed");
        server.up = true;
        await todos.again();
        expect(todos.get().status).toBe("ready");
    });

    test("a change somewhere else is there a moment later, another team's is not asked for", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        await todos.onConnected();
        jest.useFakeTimers();
        // Nobody looks at it: nothing is asked for.
        todos.onEvent("todo.changed", { teamId: "t" });
        await jest.advanceTimersByTimeAsync(3_000);
        expect(server.calls).toHaveLength(4);
        todos.watch();
        await jest.advanceTimersByTimeAsync(0);
        server.add("From the web");
        const before = server.calls.length;
        todos.onEvent("todo.changed", { teamId: "other" });
        await jest.advanceTimersByTimeAsync(3_000);
        expect(server.calls).toHaveLength(before);
        todos.onEvent("todo.changed", { teamId: "t" });
        todos.onEvent("todo.changed", { teamId: "t" });
        await jest.advanceTimersByTimeAsync(3_000);
        expect(seen(todos)).toEqual(["o From the web"]);
        // One round for both.
        expect(server.calls).toHaveLength(before + 4);
    });

    test("a row that did not change stays the same object", async () => {
        const server = new FakeTodoServer();
        server.add("One");
        const two = server.add("Two");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const [first] = todos.get().todos;
        await todos.tick(String(two.itemId), true);
        await todos.flush();
        await todos.refresh();
        expect(todos.get().todos[0]).toBe(first);
    });
});

test("a server that does not answer is asked less and less often", async () => {
    jest.useFakeTimers({ now: NOW });
    const server = new FakeTodoServer();
    const { todos } = await testTodos(server);
    server.up = false;
    todos.watch();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    // After 5, 10, 20, 40, 80, 160 and 300 seconds. Every 5 seconds it would be 120.
    expect(server.calls.length).toBeLessThanOrEqual(9);
    expect(server.calls.length).toBeGreaterThan(5);
});

test("back online, the list is asked for again when it is on a screen, or old", async () => {
    const server = new FakeTodoServer();
    const { todos, clock } = await testTodos(server);
    await todos.onConnected();
    await todos.onConnected();
    expect(server.calls).toHaveLength(4);
    clock.now += HOUR;
    await todos.onConnected();
    expect(server.calls).toHaveLength(8);
    const leave = todos.watch();
    await todos.onConnected();
    leave();
    const before = server.calls.length;
    await todos.onConnected();
    expect(server.calls).toHaveLength(before);
});

describe("a tick", () => {
    test("made offline is shown, survives a restart and is sent once", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const first = await testTodos(server);
        await first.todos.onConnected();
        server.up = false;
        first.todos.onOffline();
        await first.todos.tick(String(row.itemId), true);
        expect(seen(first.todos)).toEqual(["x Order paper"]);
        expect(first.todos.get().todos[0]).toMatchObject({ waits: true, doneAt: NOW });
        await first.todos.flush();
        first.todos.stop();

        const { todos } = await testTodos(server, { on: first.db });
        expect(seen(todos)).toEqual(["x Order paper"]);
        server.up = true;
        server.calls = [];
        await todos.onConnected();
        expect(row.isCompleted).toBe(true);
        expect(server.writes()).toHaveLength(1);
        expect(todos.get().todos[0]).toMatchObject({ done: true, waits: false });
        await todos.onConnected();
        expect(server.writes()).toHaveLength(1);
    });

    test("whose answer was lost is sent again, and one taken back after it is taken back there", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.trouble = lost;
        const undo = await todos.tick(String(row.itemId), true);
        await todos.flush();
        expect(row.isCompleted).toBe(true);
        await undo();
        server.trouble = null;
        await todos.onConnected();
        expect(row.isCompleted).toBe(false);
        expect(seen(todos)).toEqual(["o Order paper"]);
    });

    test("an older list on its way does not undo it", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const gate = Promise.withResolvers<void>();
        server.slow = gate.promise;
        const reading = todos.refresh();
        await todos.tick(String(row.itemId), true);
        await todos.flush();
        const states: string[] = [];
        todos.subscribe(() => void states.push(...seen(todos)));
        server.slow = null;
        gate.resolve();
        await reading;
        expect(new Set(states)).toEqual(new Set(["x Order paper"]));
    });

    test("ticks the open parts too; Undo opens exactly those and sets the reminders again", async () => {
        const server = new FakeTodoServer();
        const whole = server.add("Plan the visit");
        const open = server.add("Book a room", { parentItemId: whole.itemId });
        const done = server.add("Ask Priya", { parentItemId: whole.itemId, isCompleted: true });
        server.reminders.set(whole.itemId, NOW + HOUR);
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const undo = await todos.tick(String(whole.itemId), true);
        await todos.flush();
        expect([whole, open, done].map((row) => row.isCompleted)).toEqual([true, true, true]);
        expect(server.reminders.size).toBe(0);
        await undo();
        await todos.flush();
        expect([whole, open, done].map((row) => row.isCompleted)).toEqual([false, false, true]);
        expect(server.reminders.get(whole.itemId)).toBe(NOW + HOUR);
        expect(todos.find(String(whole.itemId))?.remindAt).toBe(NOW + HOUR);
    });

    test("and back again before anything was sent sends nothing", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos, store } = await testTodos(server);
        await todos.onConnected();
        const send = jest
            .spyOn(server.api, "patch")
            .mockRejectedValue(new ApiError("offline", undefined, false, true));
        const undo = await todos.tick(String(row.itemId), true);
        await todos.flush();
        await undo();
        send.mockRestore();
        await todos.onConnected();
        expect(server.writes()).toEqual([]);
        expect(await store.mark("todos.changes")).toBe("[]");
    });

    test("of one that is deleted elsewhere is forgotten without a word", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        server.add("Other");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.rows = server.rows.filter((one) => one !== row);
        await todos.tick(String(row.itemId), true);
        await todos.flush();
        expect(seen(todos)).toEqual(["o Other"]);
        expect(todos.get().putBack).toBeNull();
    });

    test("that the server refuses is put back, and the person is told", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.trouble = () => {
            throw new ApiError("rejected", 400);
        };
        await todos.tick(String(row.itemId), true);
        await todos.flush();
        expect(seen(todos)).toEqual(["o Order paper"]);
        expect(todos.get().putBack).toBe("Order paper");
        todos.clearPutBack();
        expect(todos.get().putBack).toBeNull();
    });

    test("stays when something in between answers in place of the server", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        for (const problem of [
            new ApiError("forbidden", 403),
            new ApiError("not-found", 404),
            new ApiError("server", 502),
        ]) {
            server.trouble = () => {
                throw problem;
            };
            await todos.tick(String(row.itemId), true);
            await todos.flush();
            expect(todos.get().todos[0]).toMatchObject({ done: true, waits: true });
        }
        server.trouble = null;
        await todos.onConnected();
        expect(row.isCompleted).toBe(true);
    });

    test("that the device cannot keep is not shown as done", async () => {
        const server = new FakeTodoServer();
        const row = server.add("Order paper");
        const { todos, db } = await testTodos(server);
        await todos.onConnected();
        await db.close();
        await expect(todos.tick(String(row.itemId), true)).rejects.toThrow();
        expect(seen(todos)).toEqual(["o Order paper"]);
        expect(server.writes()).toEqual([]);
    });
});

describe("a text", () => {
    const notes = [{ type: "paragraph", content: [{ type: "text", text: "Two bottles" }] }];

    test("written offline is one to-do, also when the first answer is lost", async () => {
        const server = new FakeTodoServer();
        const first = await testTodos(server);
        server.up = false;
        first.todos.onOffline();
        const id = await first.todos.add({ title: "Buy milk", day: TODAY });
        await first.todos.edit(id, { notes });
        await first.todos.tick(id, true);
        await first.todos.flush();
        first.todos.stop();
        server.up = true;
        server.trouble = lost;
        const second = await testTodos(server, { on: first.db });
        await second.todos.flush();
        second.todos.stop();
        expect(server.titles()).toEqual(["Buy milk"]);
        server.trouble = null;
        const { todos } = await testTodos(server, { on: first.db });
        await todos.onConnected();
        expect(server.rows).toEqual([
            expect.objectContaining({
                title: "Buy milk",
                notes,
                isCompleted: true,
            }),
        ]);
        expect(seen(todos)).toEqual(["x Buy milk"]);
    });

    test("with parts: the whole goes first, and they find it", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        server.up = false;
        const whole = await todos.add({ title: "Plan the visit", day: TODAY });
        await todos.add({ title: "Book a room", day: TODAY, parentId: whole });
        await todos.flush();
        server.up = true;
        await todos.onConnected();
        const [row, part] = server.rows;
        expect(part).toMatchObject({ title: "Book a room", parentItemId: row!.itemId });
        expect(todos.get().todos).toHaveLength(2);
        await todos.edit(whole, { day: "2026-12-27" });
        expect(todos.get().todos.map(({ day }) => day)).toEqual(["2026-12-27", "2026-12-27"]);
    });

    test("changed while the last one is being sent, the newest one stays", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.trouble = (work) => {
            server.trouble = null;
            void todos.edit(String(row.itemId), { title: "Three" });
            return work();
        };
        await todos.edit(String(row.itemId), { title: "Two" });
        await todos.flush();
        await todos.flush();
        expect(row.title).toBe("Three");
        expect(seen(todos)).toEqual(["o Three"]);
    });

    test("for one that is deleted elsewhere becomes a new one", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One", { categoryId: 3 });
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.rows = [];
        await todos.edit(String(row.itemId), { title: "One and more" });
        await todos.flush();
        expect(server.rows).toEqual([
            expect.objectContaining({ title: "One and more", localDate: TODAY, categoryId: 3 }),
        ]);
        expect(todos.find(String(row.itemId))?.title).toBe("One and more");
    });

    test("is not lost when the list comes without it before it is sent", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One");
        const first = await testTodos(server);
        await first.todos.onConnected();
        server.trouble = () => {
            throw new ApiError("server", 502);
        };
        await first.todos.edit(String(row.itemId), { title: "Two" });
        await first.todos.flush();
        server.rows = [];
        await first.todos.refresh();
        expect(seen(first.todos)).toEqual(["o Two"]);
        first.todos.stop();
        server.trouble = null;
        const { todos } = await testTodos(server, { on: first.db });
        await todos.onConnected();
        expect(server.titles()).toEqual(["Two"]);
        expect(seen(todos)).toEqual(["o Two"]);
    });

    test("typed while it is deleted elsewhere becomes a new one too", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const [shown] = todos.get().todos;
        server.rows = [];
        await todos.refresh();
        expect(todos.get().todos).toEqual([]);
        await todos.edit(String(row.itemId), { title: "Two" }, shown);
        await todos.flush();
        await todos.edit(String(row.itemId), { notes }, shown);
        await todos.flush();
        expect(server.rows).toEqual([expect.objectContaining({ title: "Two", notes })]);
        expect(todos.get().todos).toHaveLength(1);
    });

    test("that the server refuses stays and says so, and goes when it is tried again", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.trouble = () => {
            throw new ApiError("rejected", 400);
        };
        await todos.edit(String(row.itemId), { title: "Two" });
        await todos.flush();
        await todos.onConnected();
        expect(todos.get().todos[0]).toMatchObject({ title: "Two", refused: true });
        server.trouble = null;
        await todos.retry(String(row.itemId));
        await todos.flush();
        expect(row.title).toBe("Two");
        expect(todos.get().todos[0]).toMatchObject({ title: "Two", refused: false });
    });
});

describe("a deleted one", () => {
    test("goes with its parts when it cannot be taken back any more, also after a restart", async () => {
        const server = new FakeTodoServer();
        const whole = server.add("Plan the visit");
        server.add("Book a room", { parentItemId: whole.itemId });
        const first = await testTodos(server);
        await first.todos.onConnected();
        await first.todos.remove(String(whole.itemId));
        await first.todos.flush();
        expect(first.todos.get().todos).toEqual([]);
        expect(server.rows).toHaveLength(2);
        first.todos.stop();
        const { todos, clock } = await testTodos(server, { on: first.db });
        clock.now += 5_000;
        await todos.onConnected();
        expect(server.rows).toEqual([]);
        expect(todos.get().todos).toEqual([]);
    });

    test("comes back with Undo and nothing is sent", async () => {
        const server = new FakeTodoServer();
        const row = server.add("One");
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const undo = await todos.remove(String(row.itemId));
        await undo();
        await todos.onConnected();
        expect(seen(todos)).toEqual(["o One"]);
        expect(server.writes()).toEqual([]);
    });

    test("that was never sent is not made first", async () => {
        const server = new FakeTodoServer();
        const { todos, clock } = await testTodos(server);
        await server.api.get("/api/v2/todo/reminders/");
        const adding = todos.add({ title: "Never mind", day: TODAY });
        server.up = false;
        await todos.remove(await adding);
        clock.now += 5_000;
        server.up = true;
        await todos.onConnected();
        expect(server.rows).toEqual([]);
        expect(todos.get().todos).toEqual([]);
    });
});

test("a reminder whose time passed offline comes as soon as possible", async () => {
    const server = new FakeTodoServer();
    const row = server.add("One");
    const { todos, clock } = await testTodos(server);
    await todos.onConnected();
    server.up = false;
    await todos.remind(String(row.itemId), NOW + HOUR);
    await todos.flush();
    clock.now += 2 * HOUR;
    server.up = true;
    await todos.onConnected();
    expect(server.reminders.get(row.itemId)).toBe(clock.now + 60_000);
    await todos.remind(String(row.itemId), null);
    await todos.flush();
    expect(server.reminders.size).toBe(0);
});

describe("one that comes again", () => {
    const schedule = (over = {}) => ({
        scheduleId: 7,
        categoryId: 3,
        title: "Check the till",
        rrule: "RRULE:FREQ=DAILY",
        startDate: "2026-12-01",
        isActive: true,
        lastMaterializedDate: "2026-12-25",
        ...over,
    });

    test("is made for today by the first app that is opened, and once for a day", async () => {
        const server = new FakeTodoServer();
        server.schedules = [schedule()];
        const { todos, clock } = await testTodos(server);
        await todos.onConnected();
        expect(todos.get().todos).toMatchObject([{ title: "Check the till", tagId: 3 }]);
        await todos.refresh();
        const other = await testTodos(server);
        await other.todos.onConnected();
        expect(server.titles()).toEqual(["Check the till"]);
        clock.now += 24 * HOUR;
        await todos.refresh();
        expect(server.rows.map((row) => row.localDate)).toEqual(["2026-12-26", "2026-12-27"]);
    });

    test("is there also when another device made it a moment before", async () => {
        const server = new FakeTodoServer();
        server.schedules = [schedule()];
        const { todos } = await testTodos(server);
        // It is made after this list was read, and before this phone asks for it.
        const real = server.api.post;
        server.api.post = async (path, body) => {
            server.api.post = real;
            await real(path, body);
            return real(path, body);
        };
        await todos.onConnected();
        expect(seen(todos)).toEqual(["o Check the till"]);
        expect(server.titles()).toEqual(["Check the till"]);
    });

    test("is left alone when another device is in tomorrow already", async () => {
        const server = new FakeTodoServer();
        server.schedules = [schedule({ lastMaterializedDate: "2026-12-27" })];
        const { todos } = await testTodos(server);
        await todos.onConnected();
        expect(server.writes()).toEqual([]);
        // Also when the server says no without saying why: once, not again and again.
        server.schedules = [schedule()];
        server.trouble = () => ({ claimed: false, item: null });
        await todos.refresh();
        await todos.refresh();
        expect(server.writes()).toHaveLength(1);
    });

    test("is not made when it is paused or not due, and is tried again after a failure", async () => {
        const server = new FakeTodoServer();
        server.schedules = [
            schedule({ isActive: false }),
            schedule({ scheduleId: 8, rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO" }),
        ];
        const { todos } = await testTodos(server);
        await todos.onConnected();
        expect(server.writes()).toEqual([]);
        // The paused one is listed, to be resumed.
        expect(todos.get().repeats).toMatchObject([{ id: 7, paused: true }, { id: 8 }]);
        server.schedules = [schedule()];
        server.trouble = () => {
            throw new ApiError("server", 502);
        };
        await todos.refresh();
        expect(todos.get()).toMatchObject({ status: "ready", todos: [] });
        server.trouble = null;
        await todos.refresh();
        expect(seen(todos)).toEqual(["o Check the till"]);
    });
});

describe("tags and repeating ones", () => {
    test("a tag is made, renamed and given another color, with the text color that reads", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        await todos.onConnected();
        const tag = await todos.saveTag(null, { name: "Sales", color: "#ffd93b" });
        expect(server.calls.at(-1)!.body).toEqual({
            team_id: "t",
            name: "Sales",
            color: "#ffd93b",
            text_color: "black",
        });
        await todos.saveTag(tag.id, { name: "Shop", color: "#0044c2" });
        expect(server.calls.at(-1)!.body).toEqual({
            name: "Shop",
            color: "#0044c2",
            text_color: "white",
        });
        expect(todos.get().tags).toEqual([{ id: tag.id, name: "Shop", color: "#0044c2" }]);
    });

    test("a deleted tag leaves its to-dos, also one that is still to be sent", async () => {
        const server = new FakeTodoServer();
        server.tags = [{ categoryId: 3, name: "Sales", color: "#ff2323" }];
        server.add("Print tickets", { categoryId: 3 });
        const { todos, db } = await testTodos(server);
        await todos.onConnected();
        server.schedules = [];
        server.up = false;
        await todos.add({ title: "Call", day: TODAY, tagId: 3 });
        await expect(todos.removeTag(3)).rejects.toMatchObject({ kind: "offline" });
        expect(todos.get().tags).toHaveLength(1);
        server.up = true;
        server.trouble = (work, { method }) => {
            if (method !== "DELETE") throw new ApiError("offline");
            return work();
        };
        await todos.removeTag(3);
        expect(todos.get().tags).toEqual([]);
        expect(todos.get().todos.map(({ tagId }) => tagId)).toEqual([null, null]);
        // Also after the app is opened again.
        const again = await testTodos(null, { on: db });
        expect(again.todos.get().todos.map(({ tagId }) => tagId)).toEqual([null, null]);
    });

    test("a repeating one that is due today is made at once, and stopped ones stay away", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        await todos.onConnected();
        await todos.saveRepeat(null, {
            title: "Count the cash",
            tagId: null,
            rule: "RRULE:FREQ=DAILY",
            start: TODAY,
            paused: false,
        });
        await todos.refresh();
        expect(server.titles()).toEqual(["Count the cash"]);
        const id = todos.get().repeats[0]!.id;
        await todos.saveRepeat(id, { paused: true });
        expect(server.schedules[0]).toMatchObject({ isActive: false, rrule: "RRULE:FREQ=DAILY" });
        await todos.removeRepeat(id);
        expect(todos.get().repeats).toEqual([]);
        expect(server.titles()).toEqual(["Count the cash"]);
    });

    test("without a connection nothing of them is kept as if it were saved", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.up = false;
        await expect(todos.saveTag(null, { name: "A", color: "#000080" })).rejects.toThrow();
        await expect(todos.saveRepeat(null, { title: "B" })).rejects.toThrow();
        expect(todos.get()).toMatchObject({ tags: [], repeats: [] });
    });
});

describe("what waits in quick capture", () => {
    test("is in the list, can be ticked there, and is one to-do whoever sends it first", async () => {
        const server = new FakeTodoServer();
        const item = captured("Buy milk\nTwo bottles");
        const { todos, captured: waiting } = await testTodos(server, { captured: [item] });
        server.up = false;
        todos.onOffline();
        todos.captureChanged();
        expect(seen(todos)).toEqual(["o Buy milk"]);
        await todos.tick("cap-1", true);
        expect(seen(todos)).toEqual(["x Buy milk"]);
        await todos.flush();
        server.up = true;
        await todos.onConnected();
        // And now quick capture sends the same, and hears of the same one.
        const answer = await server.api.post<{ itemId: number }>("/api/v2/todo/items/", {
            correlation_id: "cap-1",
            title: "Buy milk",
        });
        waiting.length = 0;
        todos.captureSaved(item, String(answer.itemId));
        await todos.refresh();
        expect(server.titles()).toEqual(["Buy milk"]);
        expect(server.rows[0]!.isCompleted).toBe(true);
        expect(seen(todos)).toEqual(["x Buy milk"]);
    });

    test("keeps its place in the list when quick capture saves it, with a tick made meanwhile", async () => {
        const server = new FakeTodoServer();
        const item = captured("Buy milk", { remindAt: NOW + HOUR });
        const { todos, captured: waiting } = await testTodos(server, { captured: [item] });
        await todos.onConnected();
        expect(todos.get().todos[0]).toMatchObject({ key: "cap-1", remindAt: NOW + HOUR });
        const row = server.add("Buy milk");
        waiting.length = 0;
        todos.captureSaved(item, String(row.itemId));
        await todos.flush();
        expect(todos.get().todos).toHaveLength(1);
        expect(todos.get().todos[0]).toMatchObject({
            key: "cap-1",
            id: String(row.itemId),
            remindAt: NOW + HOUR,
        });
        // The id it had still finds it.
        await todos.tick("cap-1", true);
        await todos.flush();
        expect(row.isCompleted).toBe(true);
    });

    test("ticked offline and then saved by quick capture first: the tick follows it", async () => {
        const server = new FakeTodoServer();
        const item = captured("Buy milk");
        const { todos, captured: waiting } = await testTodos(server, {
            captured: [item],
            slow: true,
        });
        server.up = false;
        await todos.tick("cap-1", true);
        await todos.flush();
        server.up = true;
        const row = server.add("Buy milk");
        waiting.length = 0;
        todos.captureSaved(item, String(row.itemId));
        await todos.flush();
        await todos.flush();
        expect(row.isCompleted).toBe(true);
        expect(server.titles()).toEqual(["Buy milk"]);
        expect(seen(todos)).toEqual(["x Buy milk"]);
    });

    test("sent by the list and then taken back in quick capture, it is gone from the server", async () => {
        const server = new FakeTodoServer();
        const item = captured("Buy milk");
        const { todos, captured: waiting, told } = await testTodos(server, { captured: [item] });
        await todos.tick("cap-1", true);
        await todos.flush();
        expect(server.titles()).toEqual(["Buy milk"]);
        // Quick capture need not send it any more.
        expect(told).toEqual(["cap-1"]);
        waiting.length = 0;
        todos.captureTaken(item);
        await todos.flush();
        expect(server.rows).toEqual([]);
        expect(todos.get().todos).toEqual([]);
    });

    test("leaves the list when it is taken back", async () => {
        const server = new FakeTodoServer();
        const item = captured("Buy milk");
        const { todos, captured: waiting } = await testTodos(server, { captured: [item] });
        const row = server.add("Buy milk");
        waiting.length = 0;
        todos.captureSaved(item, String(row.itemId));
        await todos.flush();
        // It deletes it itself, and once more does no harm.
        server.rows = [];
        todos.captureTaken(item);
        expect(todos.get().todos).toEqual([]);
        await todos.flush();
        expect(todos.get()).toMatchObject({ todos: [], putBack: null });
    });

    test("a task or a note does not belong here", async () => {
        const { todos } = await testTodos(new FakeTodoServer(), {
            captured: [captured("Fix it", { kind: "task" })],
        });
        todos.captureChanged();
        expect(todos.get().todos).toEqual([]);
    });
});

describe("a part that is sent later", () => {
    const TOMORROW = "2026-12-27";
    async function offline() {
        const server = new FakeTodoServer();
        const row = server.add("Pack the boxes");
        const made = await testTodos(server);
        await made.todos.onConnected();
        server.up = false;
        return { ...made, server, row, id: String(row.itemId) };
    }
    const part = (parentId: string) => ({ title: "Buy tape", day: TODAY, parentId });

    test("goes to the day that the whole has by then", async () => {
        const { server, todos, id } = await offline();
        await todos.edit(id, { title: "Pack all the boxes" });
        await todos.add(part(id));
        await todos.edit(id, { day: TOMORROW });
        await todos.flush();
        server.up = true;
        await todos.onConnected();
        expect(server.rows).toMatchObject([
            { title: "Pack all the boxes", localDate: TOMORROW },
            { title: "Buy tape", localDate: TOMORROW, parentItemId: Number(id) },
        ]);
        expect(todos.get().todos.some(({ refused }) => refused)).toBe(false);
    });

    test("does not come back by itself when the whole was deleted", async () => {
        const { server, todos, clock, id, row } = await offline();
        const known = server.add("Find a pen", { parentItemId: row.itemId });
        server.up = true;
        await todos.refresh();
        server.up = false;
        await todos.remove(id);
        await todos.add(part(id));
        await todos.edit(String(known.itemId), { title: "Find two pens" });
        await todos.flush();
        clock.now += 10_000;
        server.up = true;
        await todos.onConnected();
        await todos.flush();
        expect(server.titles()).toEqual([]);
        expect(todos.get().todos).toEqual([]);
    });

    test("waits for a whole that is still in quick capture", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server, {
            captured: [captured("Pack the boxes", { stopped: "refused" as never })],
        });
        await todos.onConnected();
        await todos.add(part("cap-1"));
        await todos.flush();
        const [whole, tape] = server.rows;
        expect(server.titles()).toEqual(["Pack the boxes", "Buy tape"]);
        expect(tape!.parentItemId).toBe(whole!.itemId);
    });

    test("is not asked for again and again while the whole is refused", async () => {
        const server = new FakeTodoServer();
        const { todos } = await testTodos(server);
        await todos.onConnected();
        server.trouble = () => {
            throw new ApiError("rejected", 400, false, false, false);
        };
        const whole = await todos.add({ title: "Pack the boxes", day: TODAY });
        await todos.add(part(whole));
        await todos.flush();
        expect(server.writes()).toHaveLength(1);
        server.trouble = null;
        await todos.retry(whole);
        await todos.flush();
        expect(server.rows[1]!.parentItemId).toBe(server.rows[0]!.itemId);
    });
});
