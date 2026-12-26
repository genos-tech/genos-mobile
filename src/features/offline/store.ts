/** Chats, typed text and unsent messages on the device. */
import type { CaptureStore } from "@shared/capture";
import { chatMarks, marksOf } from "@shared/chat-profile";
import type { Chat, ChatListStore } from "@shared/chats";
import type { InboxStore } from "@shared/inbox";
import type { NoteCopyStore } from "@shared/kept-notes";
import {
    type ChatStore,
    type Delta,
    inMainTimeline,
    isMessage,
    isOlder,
    type Message,
    type RoomStore,
    type StoreChange,
    type ThreadSummary,
    type Unsent,
} from "@shared/messages";

import { applyReaction, reactionsOf } from "@shared/reactions";
import type { LinkedStore } from "@shared/linked";
import { plain, type SearchStore, searchText } from "@shared/search";
import type { TaskStore } from "@shared/tasks";
import type { ThreadStore } from "@shared/thread";

import { captureStore } from "./capture-store";
import type { Database, Tx } from "./database";
import { inboxStore } from "./inbox-store";
import { taskStore } from "./task-store";

/** One entry per version of the tables. Add to the end; never change a released one. */
const MIGRATIONS: (string | ((tx: Tx) => Promise<void>))[][] = [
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
    [`CREATE TABLE task_page (key TEXT PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL)`],
    [`ALTER TABLE message ADD COLUMN words TEXT NOT NULL DEFAULT ''`, fillWords],
];

const NO_REFS = { note: "", chat: "", project: "" };
/** What a message is found by: all a person can read in it, in one case and width. */
const foldedWords = (message: Message) => plain(searchText(message, NO_REFS));

/** Those that are on the device already. */
async function fillWords(tx: Tx) {
    for (let after = ""; ; ) {
        const rows = await tx.all<{ id: string; json: string }>(
            "SELECT id, json FROM message WHERE id > ? ORDER BY id LIMIT 500",
            [after]
        );
        for (const { id, json } of rows) {
            const words = foldedWords(JSON.parse(json) as Message);
            await tx.run("UPDATE message SET words = ? WHERE id = ?", [words, id]);
        }
        if (rows.length < 500) return;
        after = rows.at(-1)!.id;
    }
}

export async function migrate(db: Database): Promise<void> {
    const [row] = await db.all<{ user_version: number }>("PRAGMA user_version");
    for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version += 1) {
        await db.transaction(async (tx) => {
            for (const step of MIGRATIONS[version] ?? []) {
                await (typeof step === "string" ? tx.run(step) : step(tx));
            }
            await tx.run(`PRAGMA user_version = ${version + 1}`);
        });
    }
}

async function upsert(tx: Tx, message: Message) {
    await tx.run(
        `INSERT INTO message (id, channel_id, thread, ts_sent, updated, json, words)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
            channel_id = excluded.channel_id, thread = excluded.thread,
            ts_sent = excluded.ts_sent, updated = excluded.updated, json = excluded.json,
            words = excluded.words
         WHERE excluded.updated >= message.updated`,
        [
            message.id,
            message.channelId,
            message.isThreadReply ? 1 : 0,
            message.tsSent,
            Date.parse(message.tsUpdated) || 0,
            JSON.stringify(message),
            foldedWords(message),
        ]
    );
}

/** The mark of a thread the server gave in full. It goes when its chat is fetched anew. */
const fullThread = (channelId: string, rootId: string) => `thread.full.${channelId}.${rootId}`;

async function dropFullThreads(tx: Tx, channelId: string) {
    const start = fullThread(channelId, "");
    await tx.run("DELETE FROM mark WHERE substr(key, 1, ?) = ?", [start.length, start]);
}

/** Whether there was such a message. */
async function patchMessage(tx: Tx, id: string, fields: Record<string, unknown>) {
    const [row] = await tx.all<{ json: string }>("SELECT json FROM message WHERE id = ?", [id]);
    if (!row) return false;
    const message: Message = { ...(JSON.parse(row.json) as Message), ...fields };
    await tx.run("UPDATE message SET json = ?, words = ? WHERE id = ?", [
        JSON.stringify(message),
        foldedWords(message),
        id,
    ]);
    return true;
}

/** Rows of the main timeline that are shown. */
const SHOWN = `(message.thread = 0 OR json_extract(message.json, '$.alsoInChannel') = 1)
    AND json_extract(message.json, '$.deletedAt') IS NULL`;

async function setFloor(tx: Tx, channelId: string, oldest: Message | null, end: boolean) {
    await tx.run(
        `INSERT INTO floor (channel_id, ts_sent, id, at_end) VALUES (?, ?, ?, ?)
         ON CONFLICT (channel_id) DO UPDATE SET
            ts_sent = excluded.ts_sent, id = excluded.id, at_end = excluded.at_end`,
        [channelId, oldest?.tsSent ?? "", oldest?.id ?? "", end ? 1 : 0]
    );
}

/** The oldest message of the part without a gap. The floor's own message can be gone. */
async function oldestKept(tx: Pick<Tx, "all">, channelId: string) {
    const [floor] = await tx.all<{ ts_sent: string; id: string; at_end: number }>(
        "SELECT ts_sent, id, at_end FROM floor WHERE channel_id = ?",
        [channelId]
    );
    const [row] = await tx.all<{ id: string }>(
        `SELECT id FROM message WHERE channel_id = ?
            AND (thread = 0 OR json_extract(json, '$.alsoInChannel') = 1)
            AND (ts_sent, id) >= (?, ?)
         ORDER BY ts_sent, id LIMIT 1`,
        [channelId, floor?.ts_sent ?? "", floor?.id ?? ""]
    );
    return { id: row?.id ?? null, end: floor?.at_end === 1 };
}

const oldestOf = (messages: Message[]): Message | null =>
    messages.reduce<Message | null>((a, b) => (a && isOlder(a, b) ? a : b), null);

const MB = 1024 * 1024;
export interface Limit {
    /** Bytes the database may use before anything leaves it. */
    over: number;
    /** Bytes of messages that stay then, the newest of all chats together. */
    messages: number;
}
export const DATABASE_LIMIT: Limit = { over: 150 * MB, messages: 80 * MB };

/**
 * The limit is the device's, not each team's. The open team may use what the others leave of it,
 * and at least an equal part. `others`: what each of the other teams takes, in bytes.
 */
export function limitBeside(others: number[]): Limit {
    const { over, messages } = DATABASE_LIMIT;
    const left = over - others.reduce((sum, bytes) => sum + bytes, 0);
    const mine = Math.max(left, over / (others.length + 1));
    return { over: mine, messages: (mine / over) * messages };
}
/** What stays of each chat whatever its age, so none looks empty: of its main list and replies. */
export const KEEP_EACH = 100;
/** A row of the main timeline, also a deleted one. */
const IN_MAIN = `(thread = 0 OR json_extract(json, '$.alsoInChannel') = 1)`;

/**
 * Takes the oldest messages from the device when the database is over its limit. The server has
 * them all, and they are asked for again when the person goes back that far. Nothing leaves a
 * chat that is `open`: it would get shorter under the reader. The chats it took from.
 */
async function trimMessages(db: Database, limit: Limit, open: string[]): Promise<string[]> {
    const [size] = await db.all<{ used: number }>(
        `SELECT (page_count - freelist_count) * page_size AS used
         FROM pragma_page_count(), pragma_freelist_count(), pragma_page_size()`
    );
    if ((size?.used ?? 0) <= limit.over) return [];
    const channels = new Set<string>();
    await db.transaction(async (tx) => {
        const old = await tx.all<{ id: string; channel_id: string; main: number }>(
            `SELECT id, channel_id, main FROM (
                SELECT id, channel_id, ${IN_MAIN} AS main,
                    row_number() OVER (PARTITION BY channel_id, ${IN_MAIN}
                        ORDER BY ts_sent DESC, id DESC) AS place,
                    sum(length(CAST(json AS BLOB)) + length(CAST(words AS BLOB)))
                        OVER (ORDER BY ts_sent DESC, id DESC ROWS UNBOUNDED PRECEDING) AS total
                FROM message)
             WHERE place > ? AND total > ?
                AND channel_id NOT IN (SELECT value FROM json_each(?))`,
            [KEEP_EACH, limit.messages, JSON.stringify(open)]
        );
        if (!old.length) return;
        await tx.run("DELETE FROM message WHERE id IN (SELECT value FROM json_each(?))", [
            JSON.stringify(old.map((row) => row.id)),
        ]);
        for (const { channel_id: channelId } of old) channels.add(channelId);
        for (const channelId of channels) {
            const here = old.filter((row) => row.channel_id === channelId);
            // Replies are gone: no thread of the chat is known to be here in full.
            if (here.some((row) => !row.main)) await dropFullThreads(tx, channelId);
            if (!here.some((row) => row.main)) continue;
            // The part without a gap now starts later.
            const [first] = await tx.all<{ ts_sent: string; id: string }>(
                `SELECT message.ts_sent, message.id FROM message JOIN floor USING (channel_id)
                 WHERE channel_id = ? AND ${IN_MAIN}
                    AND (message.ts_sent, message.id) >= (floor.ts_sent, floor.id)
                 ORDER BY message.ts_sent, message.id LIMIT 1`,
                [channelId]
            );
            if (!first) continue;
            await tx.run("UPDATE floor SET ts_sent = ?, id = ?, at_end = 0 WHERE channel_id = ?", [
                first.ts_sent,
                first.id,
                channelId,
            ]);
        }
    });
    return [...channels];
}

/** What a person wrote or did that the server does not have. */
export interface NotSent {
    /** Goes out by itself once there is a connection, what was read and ticked off included. */
    waiting: number;
    /** Messages, notes and to-dos in it or refused by the server: what a person would miss. */
    written: number;
}

export async function notSent(db: Database): Promise<NotSent> {
    const [row] = await db.all<NotSent>(
        `WITH
            message_ AS (SELECT failed FROM unsent),
            note_ AS (SELECT json_extract(json, '$.stopped') IS NOT NULL AS failed FROM capture),
            inbox_ AS (SELECT coalesce(json_extract(json, '$.refused'), 0) AS failed
                FROM inbox_waiting),
            todo_ AS (SELECT
                    coalesce(json_extract(one.value, '$.stopped'), 0) AS failed,
                    -- Quick capture has it too, or it is only ticked, moved or deleted.
                    json_type(one.value, '$.captured') IS NULL
                        AND json_type(one.value, '$.removeAt') IS NULL
                        AND (json_type(one.value, '$.make') = 'object'
                            OR json_type(one.value, '$.set.title') IS NOT NULL
                            OR json_type(one.value, '$.set.notes') IS NOT NULL) AS typed
                FROM mark, json_each(mark.value) AS one WHERE mark.key = 'todos.changes'),
            read_ AS (SELECT 0 AS failed FROM mark
                WHERE key = 'reads.waiting' AND value <> '{}')
         SELECT
            (SELECT count(*) FROM (SELECT * FROM message_ UNION ALL SELECT * FROM note_
                UNION ALL SELECT * FROM inbox_ UNION ALL SELECT * FROM read_
                UNION ALL SELECT failed FROM todo_)
                WHERE failed = 0) AS waiting,
            (SELECT count(*) FROM (SELECT * FROM message_ UNION ALL SELECT * FROM note_
                UNION ALL SELECT failed FROM todo_ WHERE typed)) AS written`
    );
    return { waiting: row?.waiting ?? 0, written: row?.written ?? 0 };
}

export function createStore(db: Database): {
    /** Called once a run: see `trimMessages`. */
    trim(limit?: Limit, open?: string[]): Promise<void>;
} & Pick<NoteCopyStore, "dropPagesNamed"> &
    Pick<ReturnType<typeof taskStore>, "taskPages"> &
    ChatStore &
    ChatListStore &
    RoomStore &
    ThreadStore &
    SearchStore &
    LinkedStore &
    CaptureStore &
    InboxStore &
    TaskStore {
    const listeners = new Set<(change: StoreChange) => void>();
    const tell = (change: StoreChange) => listeners.forEach((listener) => listener(change));

    /** Does nothing when it was sent or deleted in the meantime. */
    async function changeUnsent(
        id: string,
        failed: boolean | null,
        change: (unsent: Unsent) => Unsent
    ) {
        await db.transaction(async (tx) => {
            const [row] = await tx.all<{ json: string }>(
                "SELECT json FROM unsent WHERE correlation_id = ?",
                [id]
            );
            if (!row) return;
            await tx.run(
                "UPDATE unsent SET failed = COALESCE(?, failed), json = ? WHERE correlation_id = ?",
                [
                    failed === null ? null : Number(failed),
                    JSON.stringify(change(JSON.parse(row.json) as Unsent)),
                    id,
                ]
            );
        });
        tell({ kind: "unsent" });
    }

    return {
        ...captureStore(db),
        ...inboxStore(db),
        ...taskStore(db),

        async trim(limit = DATABASE_LIMIT, open = []) {
            for (const channelId of await trimMessages(db, limit, open)) {
                tell({ kind: "chat", channelId });
            }
        },

        onChange(listener) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        async channels() {
            const rows = await db.all<{ channel_id: string }>(
                `SELECT channel_id FROM cursor UNION SELECT channel_id FROM message
                 UNION SELECT channel_id FROM unsent WHERE failed = 0 ORDER BY channel_id`
            );
            return rows.map((r) => r.channel_id);
        },

        async cursor(channelId, timeline) {
            const [row] = await db.all<{ value: string }>(
                "SELECT value FROM cursor WHERE channel_id = ? AND timeline = ?",
                [channelId, timeline]
            );
            return row?.value ?? null;
        },

        async applyDelta(channelId, timeline, delta: Delta) {
            const thread = timeline === "threads" ? 1 : 0;
            const messages = (delta.data.messages ?? []).filter(isMessage);
            const changed = messages.map((message) => message.id);
            let whole = !!delta.force_full_reload;
            await db.transaction(async (tx) => {
                const [known] = await tx.all(
                    "SELECT 1 FROM cursor WHERE channel_id = ? AND timeline = ?",
                    [channelId, timeline]
                );
                whole ||= !known;
                // Too long away, or too much changed: the answer replaces the copy.
                if (delta.force_full_reload) {
                    // A reply also sent to the chat belongs to the main answer, not to this one.
                    await tx.run(
                        `DELETE FROM message WHERE channel_id = ? AND ? =
                            (thread = 1 AND json_extract(json, '$.alsoInChannel') IS NOT 1)`,
                        [channelId, thread]
                    );
                }
                for (const message of messages) await upsert(tx, message);
                if (whole) await dropFullThreads(tx, channelId);
                if (whole && timeline === "main") {
                    // The newest part only when the server says so, else all there is.
                    const all = !delta.force_full_reload || !messages.length;
                    await setFloor(tx, channelId, oldestOf(messages), all);
                }
                for (const id of delta.data.deletes ?? []) {
                    if (typeof id === "string") {
                        changed.push(id);
                        await tx.run("DELETE FROM message WHERE id = ?", [id]);
                    }
                }
                for (const change of delta.data.reactions_changed ?? []) {
                    const { message_id: id, reactions } = (change ?? {}) as Record<
                        string,
                        unknown
                    >;
                    if (typeof id === "string" && Array.isArray(reactions)) {
                        if (await patchMessage(tx, id, { reactions })) changed.push(id);
                    }
                }
                // History the plan no longer shows leaves the device too.
                const cutoff = Date.parse(delta.retention?.cutoff ?? "");
                if (cutoff) {
                    const rows = await tx.all<{ id: string; ts_sent: string }>(
                        "SELECT id, ts_sent FROM message WHERE channel_id = ?",
                        [channelId]
                    );
                    for (const row of rows) {
                        if (Date.parse(row.ts_sent) < cutoff) {
                            changed.push(row.id);
                            await tx.run("DELETE FROM message WHERE id = ?", [row.id]);
                        }
                    }
                }
                if (timeline === "main") {
                    const { truncated, days } = delta.retention ?? {};
                    await tx.run(
                        `INSERT INTO mark (key, value) VALUES (?, ?)
                         ON CONFLICT (key) DO UPDATE SET value = excluded.value
                         WHERE value <> excluded.value`,
                        [chatMarks.history(channelId), truncated && days ? String(days) : ""]
                    );
                }
                await tx.run(
                    `INSERT INTO cursor (channel_id, timeline, value) VALUES (?, ?, ?)
                     ON CONFLICT (channel_id, timeline) DO UPDATE SET value = excluded.value`,
                    [channelId, timeline, delta.server_time]
                );
            });
            if (whole) tell({ kind: "chat", channelId });
            else if (changed.length) tell({ kind: "messages", ids: changed });
        },

        async save(message) {
            await db.transaction((tx) => upsert(tx, message));
            tell({ kind: "messages", ids: [message.id] });
        },

        async saveAll(messages) {
            if (!messages.length) return;
            await db.transaction(async (tx) => {
                for (const message of messages) await upsert(tx, message);
            });
            tell({ kind: "messages", ids: messages.map((message) => message.id) });
        },

        async page(channelId, before, limit) {
            const rows = await db.all<{ json: string }>(
                `SELECT message.json FROM message LEFT JOIN floor USING (channel_id)
                 WHERE channel_id = ? AND ${SHOWN}
                    AND (message.ts_sent, message.id)
                        >= (ifnull(floor.ts_sent, ''), ifnull(floor.id, ''))
                    AND (? IS NULL OR (message.ts_sent, message.id) < (?, ?))
                 ORDER BY message.ts_sent DESC, message.id DESC LIMIT ?`,
                [channelId, before ? 1 : null, before?.tsSent ?? "", before?.id ?? "", limit]
            );
            return rows.map((r) => JSON.parse(r.json) as Message);
        },

        async around(channelId, id, newer, older) {
            const [row] = await db.all<{ ts_sent: string; id: string }>(
                `SELECT message.ts_sent, message.id FROM message LEFT JOIN floor USING (channel_id)
                 WHERE channel_id = ? AND message.id = ? AND ${SHOWN}
                    AND (message.ts_sent, message.id)
                        >= (ifnull(floor.ts_sent, ''), ifnull(floor.id, ''))`,
                [channelId, id]
            );
            if (!row) return null;
            const at = { tsSent: row.ts_sent, id: row.id };
            const [after, before] = await Promise.all([
                this.newer(channelId, at, newer),
                // With the message itself.
                this.page(channelId, { tsSent: at.tsSent, id: `${at.id}\uffff` }, older + 1),
            ]);
            return [...after, ...before];
        },

        async newer(channelId, after, limit) {
            const rows = await db.all<{ json: string }>(
                `SELECT message.json FROM message
                 WHERE channel_id = ? AND ${SHOWN} AND (message.ts_sent, message.id) > (?, ?)
                 ORDER BY message.ts_sent, message.id LIMIT ?`,
                [channelId, after.tsSent, after.id, limit]
            );
            return rows.map((r) => JSON.parse(r.json) as Message).reverse();
        },

        async find(words, { channelId, before, limit }) {
            const rows = await db.all<{ json: string }>(
                `SELECT json FROM message
                 WHERE ${channelId ? "channel_id = ?" : "channel_id IN (SELECT id FROM chat)"}
                    ${words.map(() => "AND instr(words, ?) > 0").join(" ")}
                    AND (? IS NULL OR (ts_sent, id) < (?, ?))
                    AND json_extract(json, '$.deletedAt') IS NULL
                 ORDER BY ts_sent DESC, id DESC LIMIT ?`,
                [
                    ...(channelId ? [channelId] : []),
                    ...words,
                    before ? 1 : null,
                    before?.tsSent ?? "",
                    before?.id ?? "",
                    limit,
                ]
            );
            return rows.map((r) => JSON.parse(r.json) as Message);
        },

        async byIds(ids) {
            const rows = await db.all<{ json: string }>(
                "SELECT json FROM message WHERE id IN (SELECT value FROM json_each(?))",
                [JSON.stringify(ids)]
            );
            return rows.map((r) => JSON.parse(r.json) as Message);
        },

        oldest: (channelId) => oldestKept(db, channelId),

        async addOlder(channelId, before, messages, end) {
            let fits = false;
            await db.transaction(async (tx) => {
                // Not when the copy was replaced meanwhile: this would leave a gap after it.
                fits = (await oldestKept(tx, channelId)).id === before;
                if (!fits) return;
                const older = messages.filter(inMainTimeline);
                for (const message of older) await upsert(tx, message);
                const oldest = oldestOf(older);
                if (oldest) await setFloor(tx, channelId, oldest, end);
                else await tx.run("UPDATE floor SET at_end = 1 WHERE channel_id = ?", [channelId]);
            });
            return fits;
        },

        async messages(channelId) {
            const rows = await db.all<{ json: string }>(
                "SELECT json FROM message WHERE channel_id = ? ORDER BY ts_sent, id",
                [channelId]
            );
            return rows.map((r) => JSON.parse(r.json) as Message);
        },

        async remove(ids) {
            await db.transaction(async (tx) => {
                for (const id of ids) await tx.run("DELETE FROM message WHERE id = ?", [id]);
            });
            tell({ kind: "messages", ids });
        },

        async patch(id, fields) {
            let found = false;
            await db.transaction(async (tx) => {
                found = await patchMessage(tx, id, fields);
            });
            if (found) tell({ kind: "messages", ids: [id] });
        },

        async react(id, change) {
            let found = false;
            await db.transaction(async (tx) => {
                const [row] = await tx.all<{ json: string }>(
                    "SELECT json FROM message WHERE id = ?",
                    [id]
                );
                if (!row) return;
                const before = reactionsOf(JSON.parse(row.json) as Message);
                const reactions = applyReaction(before, change);
                found = await patchMessage(tx, id, { reactions });
            });
            if (found) tell({ kind: "messages", ids: [id] });
        },

        async addReplies(wanted, last) {
            let replies: Message[] = [];
            await db.transaction(async (tx) => {
                replies = wanted();
                for (const reply of replies) await upsert(tx, reply);
                const whole = last?.();
                if (whole) {
                    await tx.run("INSERT OR REPLACE INTO mark (key, value) VALUES (?, ?)", [
                        fullThread(whole.channelId, whole.rootId),
                        "1",
                    ]);
                }
            });
            if (replies.length) tell({ kind: "messages", ids: replies.map((reply) => reply.id) });
        },

        async gaveAll(channelId, rootId) {
            const rows = await db.all("SELECT 1 FROM mark WHERE key = ?", [
                fullThread(channelId, rootId),
            ]);
            return rows.length > 0;
        },

        async replies(rootId) {
            const rows = await db.all<{ json: string }>(
                `SELECT json FROM message WHERE thread = 1
                    AND json_extract(json, '$.threadRootId') = ?
                    AND json_extract(json, '$.deletedAt') IS NULL
                 ORDER BY ts_sent DESC, id DESC`,
                [rootId]
            );
            return rows.map((r) => JSON.parse(r.json) as Message);
        },

        async threads(rootIds) {
            const rows = await db.all<{ root: string; name: string | null; last: string }>(
                `SELECT json_extract(json, '$.threadRootId') AS root,
                    json_extract(json, '$.sender.userName') AS name, max(ts_sent) AS last
                 FROM message WHERE thread = 1
                    AND json_extract(json, '$.threadRootId') IN (SELECT value FROM json_each(?))
                    AND json_extract(json, '$.deletedAt') IS NULL
                 GROUP BY root, json_extract(json, '$.sender.userId') ORDER BY last DESC`,
                [JSON.stringify(rootIds)]
            );
            const threads: Record<string, ThreadSummary> = {};
            for (const { root, name, last } of rows) {
                const thread = (threads[root] ??= { people: [], last });
                if (thread.people.length < 3) thread.people.push(name ?? "");
            }
            return threads;
        },

        async forget(channelId) {
            await db.transaction(async (tx) => {
                for (const table of ["message", "cursor", "floor"]) {
                    await tx.run(`DELETE FROM ${table} WHERE channel_id = ?`, [channelId]);
                }
                await dropFullThreads(tx, channelId);
                for (const key of marksOf(channelId)) {
                    await tx.run("DELETE FROM mark WHERE key = ?", [key]);
                }
                await tx.run("UPDATE unsent SET failed = 1 WHERE channel_id = ?", [channelId]);
            });
            tell({ kind: "forgotten", channelId });
            tell({ kind: "unsent" });
        },

        async addUnsent(unsent) {
            await db.run(
                `INSERT INTO unsent (correlation_id, channel_id, created, failed, json)
                 VALUES (?, ?, ?, 0, ?)`,
                [unsent.correlationId, unsent.channelId, unsent.createdAt, JSON.stringify(unsent)]
            );
            tell({ kind: "unsent" });
        },

        async unsent() {
            const rows = await db.all<{ json: string; failed: number }>(
                "SELECT json, failed FROM unsent ORDER BY created, rowid"
            );
            return rows.map((r) => ({
                ...(JSON.parse(r.json) as Unsent),
                failed: r.failed === 1,
            }));
        },

        async confirm(message, correlationId) {
            await db.transaction(async (tx) => {
                await upsert(tx, message);
                await tx.run("DELETE FROM unsent WHERE correlation_id = ?", [correlationId]);
            });
            tell({ kind: "confirmed", id: message.id, correlationId });
        },

        async removeUnsent(correlationId, always = true) {
            await db.run(
                `DELETE FROM unsent WHERE correlation_id = ? AND (? OR failed = 1 OR EXISTS (
                    SELECT 1 FROM json_each(unsent.json, '$.attachments') AS file
                    WHERE json_extract(file.value, '$.url') IS NULL))`,
                [correlationId, always ? 1 : 0]
            );
            tell({ kind: "unsent" });
        },

        async failUnsent(correlationId, problem) {
            await changeUnsent(correlationId, true, (unsent) => ({ ...unsent, problem }));
        },

        async retryUnsent(correlationId) {
            await changeUnsent(correlationId, false, ({ problem: _, ...unsent }) => unsent);
        },

        async fileUploaded(correlationId, fileId, url) {
            // It stays failed if it became that meanwhile, such as with its chat gone.
            await changeUnsent(correlationId, null, (unsent) => ({
                ...unsent,
                attachments: unsent.attachments?.map((file) =>
                    file.id === fileId ? { ...file, url } : file
                ),
            }));
        },

        async chats() {
            const rows = await db.all<{ json: string }>("SELECT json FROM chat");
            return rows.map((r) => JSON.parse(r.json) as Chat);
        },

        async putChats(changed, gone) {
            await db.transaction(async (tx) => {
                for (const id of gone) await tx.run("DELETE FROM chat WHERE id = ?", [id]);
                for (const chat of changed) {
                    await tx.run(
                        `INSERT INTO chat (id, json) VALUES (?, ?)
                         ON CONFLICT (id) DO UPDATE SET json = excluded.json`,
                        [chat.id, JSON.stringify(chat)]
                    );
                }
            });
        },

        async numbered(channelId, key, value, rootId) {
            const field = key === "seq" ? "$.seq" : "$.taskId";
            const [row] = await db.all<{ id: string }>(
                `SELECT id FROM message WHERE channel_id = ?
                    AND CAST(json_extract(json, '${field}') AS INTEGER) = ?
                    AND ${rootId ? "thread = 1 AND json_extract(json, '$.threadRootId') = ?" : SHOWN}
                    ${key === "task_id" ? "AND thread = 0" : ""}
                    AND json_extract(json, '$.deletedAt') IS NULL
                 ORDER BY ts_sent LIMIT 1`,
                [channelId, value, ...(rootId ? [rootId] : [])]
            );
            return row?.id ?? null;
        },

        async unreadAfter(channelId, messageId, userId, latest, blocked = []) {
            // Every message of a chat takes the next number, replies too, so a missing one shows.
            const [row] = await db.all<{ place: number; later: number; unread: number }>(
                `SELECT json_extract(seen.json, '$.seq') AS place,
                    count(later.id) AS later,
                    total(later.id IS NOT NULL
                        AND (later.thread = 0 OR json_extract(later.json, '$.alsoInChannel') = 1)
                        AND json_extract(later.json, '$.deletedAt') IS NULL
                        AND json_extract(later.json, '$.sender.userId') IS NOT ?
                        AND NOT EXISTS (SELECT 1 FROM json_each(?)
                            WHERE value = json_extract(later.json, '$.sender.userId'))) AS unread
                 FROM message AS seen
                 LEFT JOIN message AS later ON later.channel_id = seen.channel_id
                    AND json_extract(later.json, '$.seq') > json_extract(seen.json, '$.seq')
                    AND json_extract(later.json, '$.seq') <= ?
                    AND later.ts_sent >= seen.ts_sent
                 WHERE seen.channel_id = ? AND seen.id = ? GROUP BY seen.id`,
                [userId, JSON.stringify(blocked), latest, channelId, messageId]
            );
            if (!row || row.later < latest - row.place) return null;
            return { place: row.place, unread: row.unread };
        },

        async mark(key) {
            const [row] = await db.all<{ value: string }>("SELECT value FROM mark WHERE key = ?", [
                key,
            ]);
            return row?.value ?? null;
        },

        async setMark(key, value) {
            await db.run(
                `INSERT INTO mark (key, value) VALUES (?, ?)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
                [key, value]
            );
        },

        async drafts() {
            const rows = await db.all<{ key: string; text: string }>(
                "SELECT key, text FROM draft"
            );
            return Object.fromEntries(rows.map((r) => [r.key, r.text]));
        },

        async setDraft(key, text) {
            if (!text) {
                await db.run("DELETE FROM draft WHERE key = ?", [key]);
                return;
            }
            await db.run(
                `INSERT INTO draft (key, text) VALUES (?, ?)
                 ON CONFLICT (key) DO UPDATE SET text = excluded.text`,
                [key, text]
            );
        },
    };
}
