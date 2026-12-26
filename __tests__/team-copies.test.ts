/** @jest-environment node */
/** What each team's copy on the phone is made of: its place, its share of the room, what waits. */
import {
    createStore,
    DATABASE_LIMIT,
    limitBeside,
    migrate,
    notSent,
} from "@/features/offline/store";
import { databases, openDatabase, removeDatabases } from "@/platform/database";
import { placeOf, teamAt } from "@/platform/team-place";
import { createMyTeams, teamLetters } from "@shared/my-teams";
import { SESSION_KEYS } from "@shared/session";
import type { Team } from "@shared/teams";

import { grant, setup } from "./helpers/fake-session";
import { damaged, files } from "./helpers/fake-sqlite";
import { nodeDatabase } from "./helpers/node-database";

jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({ getRandomBytes: (length: number) => new Uint8Array(length) }));
jest.mock("@/platform/transfer", () => ({ keepOutOfBackup: () => {} }));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return { keyStore: new MemoryStore() };
});

const MB = 1024 * 1024;

test("the first team keeps the places of a phone with one team, the others get their own", () => {
    const one = { teamId: "t1" };
    expect(placeOf(one)).toBeNull();
    expect(placeOf(one, "t2")).toBe("t2");
    const later = { teamId: "t2", homeTeamId: "t1" };
    expect(placeOf(later)).toBe("t2");
    expect(placeOf(later, "t1")).toBeNull();
    expect(teamAt(later, null)).toBe("t1");
    expect(teamAt(later, "t3")).toBe("t3");
    for (const id of ["../x", "a/b", "", "a.b"]) expect(() => placeOf(one, id)).toThrow();
});

test("the limit is the phone's: the open team has what the others leave, and an equal part", () => {
    expect(limitBeside([])).toEqual(DATABASE_LIMIT);
    expect(limitBeside([30 * MB]).over).toBe(120 * MB);
    expect(limitBeside([140 * MB]).over).toBe(75 * MB);
    expect(limitBeside([100 * MB, 100 * MB]).over).toBe(50 * MB);
    const { over, messages } = limitBeside([30 * MB]);
    expect(messages / over).toBeCloseTo(DATABASE_LIMIT.messages / DATABASE_LIMIT.over);
});

test("what waits is told apart from what a person has to look at", async () => {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    expect(await notSent(db)).toEqual({ waiting: 0, written: 0 });
    const message = {
        channelId: "c1",
        parentId: null,
        body: [],
        bodyText: "typed",
        createdAt: 1,
    };
    await store.addUnsent({ ...message, correlationId: "a", failed: false });
    await store.addUnsent({ ...message, correlationId: "b", failed: false });
    await store.failUnsent("b");
    // Refused ones are not tried again, so nothing waits for them.
    expect(await notSent(db)).toEqual({ waiting: 1, written: 2 });
    // Read on this phone, and not told yet: it goes out, and nobody has to hear of it.
    await store.setMark("reads.waiting", '{"c1":3}');
    expect(await notSent(db)).toEqual({ waiting: 2, written: 2 });
    await store.setMark("reads.waiting", "{}");
    expect(await notSent(db)).toEqual({ waiting: 1, written: 2 });
});

test("a to-do that waits is counted, once, and a tick only goes out", async () => {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const waits = async (...changes: object[]) => {
        await store.setMark("todos.changes", JSON.stringify(changes));
        return notSent(db);
    };
    const make = { title: "Tickets" };
    expect(await waits()).toEqual({ waiting: 0, written: 0 });
    expect(await waits({ make, set: {} })).toEqual({ waiting: 1, written: 1 });
    expect(await waits({ make: null, set: { title: "x" } })).toEqual({ waiting: 1, written: 1 });
    expect(await waits({ make: null, set: { done: true } })).toEqual({ waiting: 1, written: 0 });
    expect(await waits({ make, set: {}, removeAt: 5 })).toEqual({ waiting: 1, written: 0 });
    // Quick capture sends that one, and counts it.
    expect(await waits({ make, captured: true, set: {} })).toEqual({ waiting: 1, written: 0 });
    // Refused: it stays until the person has looked at it.
    expect(await waits({ make, set: {}, stopped: true })).toEqual({ waiting: 0, written: 1 });
});

test("a damaged file takes only its own team's copy with it", async () => {
    await openDatabase(null);
    await openDatabase("t2");
    expect(databases().map(({ place }) => place)).toEqual(expect.arrayContaining([null, "t2"]));
    const home = files.get("genos.db")!.db;
    const broken = files.get("genos-team-t2.db")!.db;
    damaged.add("genos-team-t2.db");
    await openDatabase("t2");
    expect(files.get("genos-team-t2.db")!.db).not.toBe(broken);
    expect(files.get("genos.db")!.db).toBe(home);
    await removeDatabases();
    expect(files.size).toBe(0);
    expect(databases()).toEqual([]);
});

test("the letters of a team are one, or two when another starts the same", () => {
    const named = (...names: string[]) => names.map((name) => ({ name }));
    expect(teamLetters("Kiosk Works")).toBe("K");
    const all = named("Kiosk Works", "kelp", "佐藤デザイン事務所", "佐藤", "Lindholm");
    expect(all.map(({ name }) => teamLetters(name, all))).toEqual([
        "KW",
        "KE",
        "佐藤",
        "佐藤",
        "L",
    ]);
    expect(teamLetters("K", named("K", "Kiosk"))).toBe("K");
    expect(teamLetters("  ")).toBe("");
});

test("the list of teams is kept, and an empty or failed answer changes nothing", async () => {
    const marks = new Map<string, string>();
    const store = {
        mark: async (key: string) => marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void marks.set(key, value),
    };
    const team = (id: string) => ({ id, name: id, guest: false, picture: "" }) as Team;
    let said: Team[] | Error = [team("a"), team("b")];
    const load = async () => {
        if (said instanceof Error) throw said;
        return said;
    };
    const onList = jest.fn();
    const teams = createMyTeams({ store, load, onList });
    await teams.open();
    expect(teams.get()).toBeNull();
    await teams.refresh();
    said = [];
    await teams.refresh();
    expect(onList).toHaveBeenCalledTimes(1);
    said = new Error("offline");
    await expect(teams.refresh()).rejects.toThrow("offline");
    const next = createMyTeams({ store, load });
    await next.open();
    expect(next.get()!.map(({ id }) => id)).toEqual(["a", "b"]);
});

test("the team is changed on the device first, with the same tokens, and only for its person", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    await session.changeTeam("t2");
    expect(session.state).toMatchObject({ account: { teamId: "t2", homeTeamId: "t1" } });
    await session.changeTeam("t3");
    expect(JSON.parse(store.values.get(SESSION_KEYS.account)!)).toMatchObject({
        teamId: "t3",
        homeTeamId: "t1",
    });
    expect(store.values.get(SESSION_KEYS.renewalToken)).toBe("r1");
    expect(server.ended).toEqual([]);

    store.failingWrites.add(SESSION_KEYS.account);
    await expect(session.changeTeam("t1")).rejects.toThrow();
    expect(session.state).toMatchObject({ account: { teamId: "t3" } });
    store.failingWrites.clear();

    // Asked for right before a sign-out: nothing of it is left.
    const late = session.changeTeam("t1");
    await session.signOut();
    await late;
    expect(session.state.status).toBe("signed-out");
    expect(store.values.has(SESSION_KEYS.account)).toBe(false);
    // The next person starts at home.
    await session.start(grant);
    expect(session.state).toMatchObject({ account: { teamId: "t1" } });
    expect(session.state).not.toHaveProperty("account.homeTeamId");
});
