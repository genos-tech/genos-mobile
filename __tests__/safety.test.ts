/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { createSafety, type Safety } from "@shared/safety";

import { nodeDatabase } from "./helpers/node-database";

const row = (id: string, name = id, blockedAt = "2026-01-02T10:00:00+00:00") => ({
    person: { id, name, avatarImgPath: "", isDeleted: false },
    blockedAt,
});

const person = (id: string) => ({ id, name: id, picture: null, deleted: false });

const made: Safety[] = [];
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => jest.useFakeTimers({ doNotFake: ["setImmediate"] }));
afterEach(() => {
    made.splice(0).forEach((safety) => safety.stop());
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
});

async function setup() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const server = {
        on: true,
        down: false,
        listDown: false,
        blocked: [row("vik", "Viktor")],
        asked: [] as string[],
        sent: [] as { path: string; body?: unknown }[],
        refuses: null as ApiError | null,
        answer: { report: { goesTo: "team" } } as unknown,
        beforeList: async () => {},
        /** The phone's clock. */
        clock: 5_000,
    };
    const api = {
        async get(path: string) {
            server.asked.push(path);
            if (server.down) throw new ApiError("offline");
            if (path === "/api/v2/runtime-config/") {
                return server.on
                    ? { report_and_block: true, report_reasons_to_support: ["hate", "sexual"] }
                    : { version: 1 };
            }
            if (server.listDown) throw new ApiError("server", 500);
            const blocks = [...server.blocked];
            await server.beforeList();
            return { blocks };
        },
        async post(path: string, body: unknown) {
            if (server.down) throw new ApiError("offline");
            if (server.refuses) throw server.refuses;
            server.sent.push({ path, body });
            return server.answer;
        },
        async delete(path: string) {
            if (server.down) throw new ApiError("offline");
            if (server.refuses) throw server.refuses;
            server.sent.push({ path });
        },
    } as unknown as Api;
    const start = async (over: Partial<Parameters<typeof createSafety>[0]> = {}) => {
        const safety = createSafety({
            store,
            api,
            userId: "me",
            teamId: "t",
            now: () => server.clock,
            ...over,
        });
        made.push(safety);
        await safety.open();
        return safety;
    };
    return { server, start };
}

const ids = (safety: Safety) => [...safety.get().ids];

it("shows nothing and asks for no blocks while the server does not offer it", async () => {
    const { server, start } = await setup();
    server.on = false;
    const safety = await start();
    await safety.refresh();
    expect(safety.get()).toMatchObject({ on: false, blocked: [] });
    expect(server.asked).toEqual(["/api/v2/runtime-config/"]);
});

it("reads the list and keeps it on the device for a start without a network", async () => {
    const { server, start } = await setup();
    const first = await start();
    await first.refresh();
    expect(first.get()).toMatchObject({ on: true, list: "ready", round: 0 });
    expect(first.get().blocked).toEqual([
        {
            id: "vik",
            name: "Viktor",
            picture: null,
            deleted: false,
            since: Date.parse("2026-01-02T10:00:00+00:00"),
        },
    ]);
    expect([...first.get().supportReasons]).toEqual(["hate", "sexual"]);

    server.down = true;
    const second = await start();
    expect(second.get()).toMatchObject({ on: true, list: "ready" });
    expect(ids(second)).toEqual(["vik"]);
    // A failed read takes nothing away.
    await second.refresh();
    expect(ids(second)).toEqual(["vik"]);
});

it("forgets the list when the server stops offering it", async () => {
    const { server, start } = await setup();
    const safety = await start();
    await safety.refresh();
    server.on = false;
    await safety.refresh();
    expect(ids(safety)).toEqual([]);
    server.down = true;
    expect((await start()).get().on).toBe(false);
});

it("says that the list did not load, and tries again by itself", async () => {
    const { server, start } = await setup();
    server.listDown = true;
    const safety = await start();
    await safety.refresh();
    expect(safety.get()).toMatchObject({ on: true, list: "failed" });
    server.listDown = false;
    jest.advanceTimersByTime(30_000);
    await settle();
    expect(safety.get().list).toBe("ready");
});

it("reads the list again when the server says it changed, and counts who is new", async () => {
    const { server, start } = await setup();
    const safety = await start();
    await safety.refresh();
    server.blocked = [row("ana"), ...server.blocked];
    safety.onEvent("blocks.changed");
    await settle();
    expect(ids(safety)).toEqual(["ana", "vik"]);
    expect(safety.get().round).toBe(1);
    // An unblock closes nothing that was opened.
    server.blocked = [];
    safety.onEvent("blocks.changed");
    await settle();
    expect(safety.get().round).toBe(1);
});

it("blocks and unblocks at once, and keeps both", async () => {
    const { server, start } = await setup();
    const safety = await start();
    await safety.refresh();
    expect(await safety.block(person("ana"))).toBe("done");
    expect(ids(safety)).toEqual(["ana", "vik"]);
    expect(safety.get().blocked[0]!.since).toBe(5_000);
    expect(await safety.unblock("vik")).toBe("done");
    expect(ids(safety)).toEqual(["ana"]);
    expect(server.sent).toEqual([
        { path: "/api/v3/blocks/", body: { userId: "ana" } },
        { path: "/api/v3/blocks/vik/" },
    ]);
    server.down = true;
    expect(ids(await start())).toEqual(["ana"]);
});

it("keeps the server's marks counting after a block made before the list was read", async () => {
    const { server, start } = await setup();
    server.listDown = true;
    const safety = await start();
    await safety.refresh();
    expect(await safety.block(person("ana"))).toBe("done");
    await settle();
    expect(ids(safety)).toEqual(["ana"]);
    expect(safety.get().list).not.toBe("ready");
    expect(await safety.unblock("otto")).toBe("done");
    expect(safety.get().list).not.toBe("ready");
    // The block is on the device, still as part of a list that is not complete.
    server.down = true;
    const later = await start();
    expect(ids(later)).toEqual(["ana"]);
    expect(later.get().list).toBe("loading");
});

it("keeps a block made while the list was on its way", async () => {
    const { server, start } = await setup();
    const safety = await start();
    await safety.refresh();
    let release = () => {};
    server.beforeList = () => new Promise<void>((resolve) => (release = resolve));
    const reading = safety.refresh();
    await settle();
    await safety.block(person("ana"));
    server.beforeList = async () => {};
    server.blocked = [row("ana"), ...server.blocked];
    release();
    await reading;
    expect(ids(safety)).toEqual(["ana", "vik"]);
});

it("changes nothing when a block or an unblock does not work", async () => {
    const { server, start } = await setup();
    const safety = await start();
    await safety.refresh();
    server.refuses = new ApiError("rejected", 409, false, false, false, "block_limit");
    expect(await safety.block(person("ana"))).toBe("limit");
    server.refuses = new ApiError("server", 500);
    expect(await safety.block(person("ana"))).toBe("failed");
    expect(await safety.unblock("vik")).toBe("failed");
    server.refuses = null;
    server.down = true;
    expect(await safety.block(person("ana"))).toBe("offline");
    expect(await safety.unblock("vik")).toBe("offline");
    expect(ids(safety)).toEqual(["vik"]);
});

it("sends a report and says who answers it", async () => {
    const { server, start } = await setup();
    const safety = await start();
    const report = { reason: "spam" as const, note: "  twice  ", toSupport: false };
    expect(await safety.report({ kind: "message", messageId: "m1" }, report)).toEqual({
        goesTo: "team",
    });
    expect(server.sent).toEqual([
        {
            path: "/api/v3/reports/",
            body: {
                item: { kind: "message", messageId: "m1" },
                reason: "spam",
                note: "twice",
                toSupport: false,
            },
        },
    ]);
    server.answer = { report: { goesTo: "support" } };
    expect(await safety.report({ kind: "message", messageId: "m1" }, report)).toEqual({
        goesTo: "support",
    });
});

it.each([
    [new ApiError("server", 429, false, false, false, "report_limit"), "limit"],
    [new ApiError("not-found", 404), "gone"],
    [new ApiError("server", 429), "failed"],
    [new ApiError("offline"), "offline"],
])("says why a report was not sent: %s %s", async (refusal, failed) => {
    const { server, start } = await setup();
    server.refuses = refusal;
    const safety = await start();
    const item = { kind: "person" as const, teamId: "t", userId: "vik" };
    expect(await safety.report(item, { reason: "other", note: "", toSupport: true })).toEqual({
        failed,
    });
});

it("off stays off in another team, whose copy is from when it was on", async () => {
    const { server, start: startOne } = await setup();
    const other = await setup();
    const startTwo = (known?: ReturnType<Safety["get"]>) =>
        other.start({ teamId: "t2", known: known ?? null });
    // Both teams have their copy from while the server offered it.
    await (await startTwo()).refresh();
    const one = await startOne();
    await one.refresh();
    server.on = false;
    await one.refresh();
    other.server.down = true;
    expect((await startTwo(one.get())).get()).toMatchObject({ on: false, blocked: [] });
    // It stays with that team, also after the app was ended.
    expect((await startTwo()).get().on).toBe(false);
});

it("also when the app was ended between the news and the change of team", async () => {
    const { server, start: startOne } = await setup();
    const other = await setup();
    await (await other.start({ teamId: "t2" })).refresh();
    server.on = false;
    await (await startOne()).refresh();
    server.down = true;
    other.server.down = true;
    const one = await startOne();
    expect((await other.start({ teamId: "t2", known: one.get() })).get().on).toBe(false);
});

it("a team whose copy says off takes the newer word that it is on", async () => {
    const { server, start: startOne } = await setup();
    const other = await setup();
    other.server.on = false;
    await (await other.start({ teamId: "t2" })).refresh();
    const one = await startOne();
    await one.refresh();
    server.down = true;
    other.server.down = true;
    expect((await other.start({ teamId: "t2", known: one.get() })).get().on).toBe(true);
});

it("an older off does not erase what a team learned later", async () => {
    const { server, start: startOne } = await setup();
    const other = await setup();
    server.on = false;
    await (await startOne()).refresh();
    // Later it is offered, and the other team reads whom the person blocked.
    other.server.clock = 9_000;
    await (await other.start({ teamId: "t2" })).refresh();
    // The app starts in the first team without a network, then changes.
    server.down = true;
    other.server.down = true;
    const one = await startOne();
    const two = await other.start({ teamId: "t2", known: one.get() });
    expect(two.get()).toMatchObject({ on: true, list: "ready" });
    expect(ids(two)).toEqual(["vik"]);
});

it("an older on does not bring back what a team learned later to be off", async () => {
    const { server, start: startOne } = await setup();
    const other = await setup();
    await (await startOne()).refresh();
    other.server.clock = 9_000;
    other.server.on = false;
    await (await other.start({ teamId: "t2" })).refresh();
    server.down = true;
    other.server.down = true;
    const one = await startOne();
    expect((await other.start({ teamId: "t2", known: one.get() })).get().on).toBe(false);
});
