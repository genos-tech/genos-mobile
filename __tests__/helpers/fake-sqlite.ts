/// <reference types="node" />
/**
 * `expo-sqlite` on Node's own SQLite, for tests of the app's own database code. As in Expo, a
 * second open gets the connection that is open already, and an open file cannot be deleted.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** Database files that exist, by name. */
export const files = new Map<string, { db: DatabaseSync; open: number }>();
const device = mkdtempSync(join(tmpdir(), "genos-databases-"));
process.on("exit", () => rmSync(device, { recursive: true, force: true }));
export const defaultDatabaseDirectory = join(device, "My App/Documents/SQLite");
/** The app lists the folder; what is in a database is only in memory here. */
const onDisk = (name: string) => join(defaultDatabaseDirectory, name);
/** Statements that fail, as on a full device. */
export const trouble: { with: RegExp | null } = { with: null };
/** Files that cannot be read any more, until they are deleted. */
export const damaged = new Set<string>();

export async function deleteDatabaseAsync(name: string) {
    const file = files.get(name);
    if (!file) throw new Error(`Database ${name} not found`);
    if (file.open) throw new Error(`Unable to delete database ${name} that is currently open`);
    files.delete(name);
    damaged.delete(name);
    rmSync(onDisk(name), { force: true });
}

export async function openDatabaseAsync(name: string) {
    const file = files.get(name) ?? { db: new DatabaseSync(":memory:"), open: 0 };
    files.set(name, file);
    mkdirSync(defaultDatabaseDirectory, { recursive: true });
    writeFileSync(onDisk(name), "");
    file.open += 1;
    const { db } = file;
    let closed = false;
    const run = async <T>(sql: string, work: () => T): Promise<T> => {
        if (closed) throw new Error("the database is closed");
        if (damaged.has(name)) throw new Error("file is not a database");
        if (trouble.with?.test(sql)) throw new Error("database or disk is full");
        return work();
    };
    return {
        execAsync: async () => {},
        getFirstAsync: async () => ({ cipher_version: "4" }),
        getAllAsync: (sql: string, params: SQLInputValue[] = []) =>
            run(sql, () => db.prepare(sql).all(...params)),
        runAsync: (sql: string, params: SQLInputValue[] = []) =>
            run(sql, () => db.prepare(sql).run(...params)),
        withTransactionAsync: async (work: () => Promise<void>) => work(),
        closeAsync: async () => {
            if (!closed) file.open -= 1;
            closed = true;
        },
    };
}
