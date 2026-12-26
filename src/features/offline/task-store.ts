/** The task pages on the device. */
import type { NoteCopyStore } from "@shared/kept-notes";
import { PROJECT_PICTURE } from "@shared/page-pictures";
import type { TaskStore } from "@shared/tasks";

import type { Database } from "./database";

export function taskStore(db: Database): TaskStore &
    Pick<NoteCopyStore, "keepPagesNamed"> & {
        /** Every page, the newest first: the search finds the tasks of them. */
        taskPages(): Promise<{ key: string; value: unknown }[]>;
    } {
    return {
        async taskPages() {
            // Not the copies of notes, which are kept here too.
            const rows = await db.all<{ key: string; json: string }>(
                `SELECT key, json FROM task_page
                 WHERE key IN ('mine', 'projects')
                    OR key LIKE 'project:%' OR key LIKE 'task:%'
                 ORDER BY at DESC, rowid DESC`
            );
            return rows.map(({ key, json }) => ({ key, value: JSON.parse(json) as unknown }));
        },

        async taskPage(key) {
            const [row] = await db.all<{ at: number; json: string }>(
                "SELECT at, json FROM task_page WHERE key = ?",
                [key]
            );
            return row ? { at: row.at, value: JSON.parse(row.json) as unknown } : null;
        },

        putTaskPage: (key, at, value, most) =>
            db.transaction(async (tx) => {
                await tx.run(
                    `INSERT INTO task_page (key, at, json) VALUES (?, ?, ?)
                     ON CONFLICT (key) DO UPDATE SET at = excluded.at, json = excluded.json`,
                    [key, at, JSON.stringify(value)]
                );
                if (!most) return;
                await tx.run(
                    `DELETE FROM task_page WHERE key LIKE ? AND key NOT IN (
                        SELECT key FROM task_page WHERE key LIKE ?
                        ORDER BY at DESC, rowid DESC LIMIT ?)`,
                    [`${most.like}%`, `${most.like}%`, most.count]
                );
            }),

        keepTaskPagesOf: (projectIds) => {
            const ids = JSON.stringify(projectIds);
            return db.run(
                `DELETE FROM task_page WHERE
                    (key LIKE 'project:%' AND CAST(substr(key, 9) AS INTEGER)
                        NOT IN (SELECT value FROM json_each(?)))
                    OR (key LIKE 'plan:%' AND CAST(substr(key, 6) AS INTEGER)
                        NOT IN (SELECT value FROM json_each(?)))
                    OR (key LIKE '${PROJECT_PICTURE}%'
                        AND CAST(substr(key, ${PROJECT_PICTURE.length + 1}) AS INTEGER)
                        NOT IN (SELECT value FROM json_each(?)))
                    OR (key LIKE 'task:%' AND json_extract(json, '$.task.projectId')
                        NOT IN (SELECT value FROM json_each(?)))`,
                [ids, ids, ids, ids]
            );
        },

        removeTaskPage: (key) => db.run("DELETE FROM task_page WHERE key = ?", [key]),

        keepPagesNamed: (prefix, keys, before) =>
            db.run(
                `DELETE FROM task_page WHERE key LIKE ? AND at < ?
                    AND key NOT IN (SELECT value FROM json_each(?))`,
                [`${prefix}%`, before, JSON.stringify(keys)]
            ),
    };
}
