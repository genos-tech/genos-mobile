/** @jest-environment node */
/** A phone that has the app already: its saved data must survive the next version. */
import type { Database } from "@/features/offline/database";
import { createStore, migrate } from "@/features/offline/store";

import { nodeDatabase } from "./helpers/node-database";

/**
 * The tables as commit b10f6da makes them: a build that is on a phone. A copy, never to be changed
 * together with the store. When a newer build is on phones, its steps get a copy and a test too.
 */
const INSTALLED: string[][] = [
    [
        `CREATE TABLE message (
            id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, thread INTEGER NOT NULL,
            ts_sent TEXT NOT NULL, updated INTEGER NOT NULL, json TEXT NOT NULL)`,
        `CREATE INDEX message_channel ON message (channel_id, ts_sent)`,
        `CREATE TABLE cursor (
            channel_id TEXT NOT NULL, timeline TEXT NOT NULL, value TEXT NOT NULL,
            PRIMARY KEY (channel_id, timeline))`,
        `CREATE TABLE unsent (
            correlation_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, created INTEGER NOT NULL,
            failed INTEGER NOT NULL, json TEXT NOT NULL)`,
        `CREATE TABLE draft (key TEXT PRIMARY KEY, text TEXT NOT NULL)`,
    ],
    [
        `CREATE TABLE chat (id TEXT PRIMARY KEY, json TEXT NOT NULL)`,
        `CREATE TABLE mark (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    ],
    [
        `CREATE INDEX message_order ON message (channel_id, ts_sent, id)`,
        `DROP INDEX message_channel`,
        // From here on a chat's main timeline has no gap; at_end: there is nothing older either.
        `CREATE TABLE floor (
            channel_id TEXT PRIMARY KEY, ts_sent TEXT NOT NULL, id TEXT NOT NULL,
            at_end INTEGER NOT NULL)`,
    ],
    [
        `CREATE INDEX message_root ON message (json_extract(json, '$.threadRootId'))
            WHERE thread = 1`,
    ],
    [`CREATE TABLE capture (id TEXT PRIMARY KEY, created INTEGER NOT NULL, json TEXT NOT NULL)`],
    [
        `CREATE TABLE inbox (key TEXT PRIMARY KEY, json TEXT NOT NULL)`,
        `CREATE TABLE inbox_waiting (
            key TEXT PRIMARY KEY, created INTEGER NOT NULL, json TEXT NOT NULL)`,
    ],
];

const ROWS: Record<string, Record<string, string | number>[]> = {
    message: [
        row("m1", 0, "2026-12-01T10:00:00+00:00", { bodyText: "First" }),
        row("m2", 0, "2026-12-01T10:01:00+00:00", { bodyText: "Second" }),
        row("m3", 1, "2026-12-01T10:02:00+00:00", { bodyText: "Reply", threadRootId: "m1" }),
    ],
    cursor: [{ channel_id: "c1", timeline: "main", value: "2026-12-01T10:03:00+00:00" }],
    unsent: [
        {
            correlation_id: "u1",
            channel_id: "c1",
            created: 5,
            failed: 0,
            json: JSON.stringify({ correlationId: "u1", channelId: "c1", bodyText: "Not sent" }),
        },
    ],
    draft: [{ key: "c1", text: "Half a thought" }],
    chat: [{ id: "c1", json: JSON.stringify({ id: "c1", name: "Release" }) }],
    mark: [{ key: "chats", value: "2026-12-01T10:03:00+00:00" }],
    floor: [{ channel_id: "c1", ts_sent: "2026-12-01T10:00:00+00:00", id: "m1", at_end: 1 }],
    capture: [{ id: "n1", created: 6, json: JSON.stringify({ id: "n1", text: "Buy milk" }) }],
    inbox: [{ key: "open", json: JSON.stringify({ items: [] }) }],
    inbox_waiting: [{ key: "a1", created: 7, json: JSON.stringify({ key: "a1" }) }],
};

function row(id: string, thread: 0 | 1, sent: string, fields: Record<string, unknown>) {
    const message = { id, channelId: "c1", isThreadReply: thread === 1, tsSent: sent };
    const json = JSON.stringify({ ...message, tsUpdated: sent, deletedAt: null, ...fields });
    return { id, channel_id: "c1", thread, ts_sent: sent, updated: Date.parse(sent), json };
}

/** A database as the installed build leaves it, with something in every table. */
async function installed() {
    const db = nodeDatabase();
    for (const statement of INSTALLED.flat()) await db.run(statement);
    await db.run(`PRAGMA user_version = ${INSTALLED.length}`);
    for (const [table, rows] of Object.entries(ROWS)) {
        for (const values of rows) {
            const names = Object.keys(values);
            await db.run(
                `INSERT INTO ${table} (${names}) VALUES (${names.map(() => "?")})`,
                Object.values(values)
            );
        }
    }
    return db;
}

const schema = (db: Database) =>
    db.all<{ name: string; sql: string | null }>(
        "SELECT name, sql FROM sqlite_master ORDER BY name"
    );

test("an update keeps every row of the installed version, in every table", async () => {
    const db = await installed();
    const tables = (await schema(db)).filter(({ sql }) => sql?.startsWith("CREATE TABLE"));
    // A table without a row here would prove nothing.
    expect(tables.map(({ name }) => name)).toEqual(Object.keys(ROWS).sort());
    await migrate(db);
    for (const [table, rows] of Object.entries(ROWS)) {
        // By name: a later step may add a column to a table.
        const columns = Object.keys(rows[0]!);
        expect(await db.all(`SELECT ${columns} FROM ${table} ORDER BY rowid`)).toEqual(rows);
    }
    const store = createStore(db);
    expect((await store.messages("c1")).map((message) => message.bodyText)).toEqual([
        "First",
        "Second",
        "Reply",
    ]);
    expect((await store.replies("m1")).map((message) => message.id)).toEqual(["m3"]);
    expect((await store.unsent()).map((unsent) => unsent.bodyText)).toEqual(["Not sent"]);
    expect((await store.drafts()).c1).toBe("Half a thought");
    expect((await store.captured()).map((item) => item.id)).toEqual(["n1"]);
});

test("after an update the tables are those of a new install", async () => {
    // It fails when a step of the installed version is changed, moved or taken out.
    const updated = await installed();
    await migrate(updated);
    const fresh = nodeDatabase();
    await migrate(fresh);
    expect(await schema(updated)).toEqual(await schema(fresh));
    const version = "PRAGMA user_version";
    expect(await updated.all(version)).toEqual(await fresh.all(version));
});

test("what the update adds can be used at once", async () => {
    const db = await installed();
    await migrate(db);
    const store = createStore(db);
    expect(await store.taskPage("mine")).toBeNull();
    await store.putTaskPage("mine", 1, { tasks: [] });
    expect(await store.taskPage("mine")).toEqual({ at: 1, value: { tasks: [] } });
    // The messages that were on the phone already can be searched.
    const found = await store.find(["reply"], { before: null, limit: 10 });
    expect(found.map((message) => message.id)).toEqual(["m3"]);
});
