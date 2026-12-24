/// <reference types="node" />
/** The store's database on Node's own SQLite, so the real SQL runs in the tests. */
import { DatabaseSync } from "node:sqlite";

import type { Database, Tx, Value } from "@/features/offline/database";

export function nodeDatabase(): Database {
    const db = new DatabaseSync(":memory:");
    const tx: Tx = {
        run: async (sql, params: Value[] = []) => void db.prepare(sql).run(...params),
        all: async <T>(sql: string, params: Value[] = []) => db.prepare(sql).all(...params) as T[],
    };
    // One operation at a time, as on the device.
    let queue: Promise<unknown> = Promise.resolve();
    const next = <T>(work: () => Promise<T>): Promise<T> => {
        const result = queue.then(work, work);
        queue = result.catch(() => {});
        return result;
    };
    return {
        run: (sql, params) => next(() => tx.run(sql, params)),
        all: <T>(sql: string, params?: Value[]) => next(() => tx.all<T>(sql, params)),
        transaction: (work) =>
            next(async () => {
                db.exec("BEGIN");
                try {
                    await work(tx);
                    db.exec("COMMIT");
                } catch (error) {
                    db.exec("ROLLBACK");
                    throw error;
                }
            }),
        close: async () => db.close(),
    };
}
