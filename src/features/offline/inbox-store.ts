/** The inbox on the device: its entries, and what the person did that the server has not heard. */
import type { InboxStore, Waiting } from "@shared/inbox";
import type { Entry } from "@shared/inbox-server";

import type { Database } from "./database";

export function inboxStore(db: Database): Omit<InboxStore, "mark" | "drafts" | "setDraft"> {
    const read = async <T>(sql: string) =>
        (await db.all<{ json: string }>(sql)).map((row) => JSON.parse(row.json) as T);
    const put = (on: Pick<Database, "run">, waiting: Waiting) =>
        on.run(
            `INSERT INTO inbox_waiting (key, created, json) VALUES (?, ?, ?)
             ON CONFLICT (key) DO UPDATE SET json = excluded.json`,
            [waiting.entry.key, waiting.at, JSON.stringify(waiting)]
        );
    const remove = (on: Pick<Database, "run">, key: string) =>
        on.run("DELETE FROM inbox_waiting WHERE key = ?", [key]);
    return {
        entries: () => read<Entry>("SELECT json FROM inbox"),

        putEntries: (changed, gone, marks = {}) =>
            db.transaction(async (tx) => {
                for (const key of gone) await tx.run("DELETE FROM inbox WHERE key = ?", [key]);
                for (const entry of changed) {
                    await tx.run(
                        `INSERT INTO inbox (key, json) VALUES (?, ?)
                         ON CONFLICT (key) DO UPDATE SET json = excluded.json`,
                        [entry.key, JSON.stringify(entry)]
                    );
                }
                for (const [key, value] of Object.entries(marks)) {
                    await tx.run(
                        `INSERT INTO mark (key, value) VALUES (?, ?)
                         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
                        [key, value]
                    );
                }
            }),

        waiting: () => read<Waiting>("SELECT json FROM inbox_waiting ORDER BY created, rowid"),

        putWaiting: (waiting) => put(db, waiting),

        removeWaiting: (key) => remove(db, key),

        changeWaiting: (changed, gone) =>
            db.transaction(async (tx) => {
                for (const key of gone) await remove(tx, key);
                for (const waiting of changed) await put(tx, waiting);
            }),
    };
}
