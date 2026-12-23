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
    return {
        ...tx,
        transaction: async (work) => {
            db.exec("BEGIN");
            try {
                await work(tx);
                db.exec("COMMIT");
            } catch (error) {
                db.exec("ROLLBACK");
                throw error;
            }
        },
        close: async () => db.close(),
    };
}
