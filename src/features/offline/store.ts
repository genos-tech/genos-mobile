/** Chats, typed text and unsent messages on the device. */
import type { Chat, ChatListStore } from "@shared/chats";
import {
    type ChatStore,
    type Delta,
    isMessage,
    type Message,
    type Unsent,
} from "@shared/messages";

import type { Database, Tx } from "./database";

/** One entry per version of the tables. Add to the end; never change a released one. */
const MIGRATIONS: string[][] = [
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
];

export async function migrate(db: Database): Promise<void> {
    const [row] = await db.all<{ user_version: number }>("PRAGMA user_version");
    for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version += 1) {
        await db.transaction(async (tx) => {
            for (const statement of MIGRATIONS[version] ?? []) await tx.run(statement);
            await tx.run(`PRAGMA user_version = ${version + 1}`);
        });
    }
}

async function upsert(tx: Tx, message: Message) {
    await tx.run(
        `INSERT INTO message (id, channel_id, thread, ts_sent, updated, json)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
            channel_id = excluded.channel_id, thread = excluded.thread,
            ts_sent = excluded.ts_sent, updated = excluded.updated, json = excluded.json
         WHERE excluded.updated >= message.updated`,
        [
            message.id,
            message.channelId,
            message.isThreadReply ? 1 : 0,
            message.tsSent,
            Date.parse(message.tsUpdated) || 0,
            JSON.stringify(message),
        ]
    );
}

async function patchMessage(tx: Tx, id: string, fields: Record<string, unknown>) {
    const [row] = await tx.all<{ json: string }>("SELECT json FROM message WHERE id = ?", [id]);
    if (!row) return;
    await tx.run("UPDATE message SET json = ? WHERE id = ?", [
        JSON.stringify({ ...(JSON.parse(row.json) as Message), ...fields }),
        id,
    ]);
}

export function createStore(db: Database): ChatStore &
    ChatListStore & {
        draft(key: string): Promise<string>;
        setDraft(key: string, text: string): Promise<void>;
    } {
    return {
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
            await db.transaction(async (tx) => {
                // Too long away, or too much changed: the answer replaces the copy.
                if (delta.force_full_reload) {
                    await tx.run("DELETE FROM message WHERE channel_id = ? AND thread = ?", [
                        channelId,
                        thread,
                    ]);
                }
                for (const message of delta.data.messages ?? []) {
                    if (isMessage(message)) await upsert(tx, message);
                }
                for (const id of delta.data.deletes ?? []) {
                    if (typeof id === "string") {
                        await tx.run("DELETE FROM message WHERE id = ?", [id]);
                    }
                }
                for (const change of delta.data.reactions_changed ?? []) {
                    const { message_id: id, reactions } = (change ?? {}) as Record<
                        string,
                        unknown
                    >;
                    if (typeof id === "string" && Array.isArray(reactions)) {
                        await patchMessage(tx, id, { reactions });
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
                            await tx.run("DELETE FROM message WHERE id = ?", [row.id]);
                        }
                    }
                }
                await tx.run(
                    `INSERT INTO cursor (channel_id, timeline, value) VALUES (?, ?, ?)
                     ON CONFLICT (channel_id, timeline) DO UPDATE SET value = excluded.value`,
                    [channelId, timeline, delta.server_time]
                );
            });
        },

        save: (message) => db.transaction((tx) => upsert(tx, message)),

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
        },

        patch: (id, fields) => db.transaction((tx) => patchMessage(tx, id, fields)),

        async forget(channelId) {
            await db.transaction(async (tx) => {
                for (const table of ["message", "cursor"]) {
                    await tx.run(`DELETE FROM ${table} WHERE channel_id = ?`, [channelId]);
                }
                await tx.run("UPDATE unsent SET failed = 1 WHERE channel_id = ?", [channelId]);
            });
        },

        async addUnsent(unsent) {
            await db.run(
                `INSERT INTO unsent (correlation_id, channel_id, created, failed, json)
                 VALUES (?, ?, ?, 0, ?)`,
                [unsent.correlationId, unsent.channelId, unsent.createdAt, JSON.stringify(unsent)]
            );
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

        async removeUnsent(correlationId) {
            await db.run("DELETE FROM unsent WHERE correlation_id = ?", [correlationId]);
        },

        async failUnsent(correlationId) {
            await db.run("UPDATE unsent SET failed = 1 WHERE correlation_id = ?", [correlationId]);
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

        async unreadAfter(channelId, messageId, userId, latest) {
            // Every message of a chat takes the next number, replies too, so a missing one shows.
            const [row] = await db.all<{ place: number; later: number; unread: number }>(
                `SELECT json_extract(seen.json, '$.seq') AS place,
                    count(later.id) AS later,
                    total(later.id IS NOT NULL
                        AND (later.thread = 0 OR json_extract(later.json, '$.alsoInChannel') = 1)
                        AND json_extract(later.json, '$.deletedAt') IS NULL
                        AND json_extract(later.json, '$.sender.userId') IS NOT ?) AS unread
                 FROM message AS seen
                 LEFT JOIN message AS later ON later.channel_id = seen.channel_id
                    AND json_extract(later.json, '$.seq') > json_extract(seen.json, '$.seq')
                    AND json_extract(later.json, '$.seq') <= ?
                    AND later.ts_sent >= seen.ts_sent
                 WHERE seen.channel_id = ? AND seen.id = ? GROUP BY seen.id`,
                [userId, latest, channelId, messageId]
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

        async draft(key) {
            const [row] = await db.all<{ text: string }>("SELECT text FROM draft WHERE key = ?", [
                key,
            ]);
            return row?.text ?? "";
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
