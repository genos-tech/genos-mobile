/// <reference types="node" />
/** `expo-sqlite` on Node's own SQLite, for tests of the app's own database code. */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** Database files that exist, by name. */
export const files = new Map<string, DatabaseSync>();

export const deleteDatabaseAsync = async (name: string) => void files.delete(name);

export async function openDatabaseAsync(name: string) {
    const db = files.get(name) ?? new DatabaseSync(":memory:");
    files.set(name, db);
    let closed = false;
    const run = async <T>(work: () => T): Promise<T> => {
        if (closed) throw new Error("the database is closed");
        return work();
    };
    return {
        execAsync: async () => {},
        getFirstAsync: async () => ({ cipher_version: "4" }),
        getAllAsync: (sql: string, params: SQLInputValue[] = []) =>
            run(() => db.prepare(sql).all(...params)),
        runAsync: (sql: string, params: SQLInputValue[] = []) =>
            run(() => db.prepare(sql).run(...params)),
        withTransactionAsync: async (work: () => Promise<void>) => work(),
        closeAsync: async () => void (closed = true),
    };
}
