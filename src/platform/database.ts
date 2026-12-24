/**
 * The app's database file, encrypted with SQLCipher. Its key is random, made on this device and
 * kept in the key store, so the file is unreadable in a backup or on another device. Sign-out
 * deletes both.
 */
import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";

import type { Database, Tx, Value } from "@/features/offline/database";

import { keyStore } from "./key-store";

const FILE = "genos.db";
const KEY = "genos.database.key";

let open: SQLite.SQLiteDatabase | null = null;

async function databaseKey(): Promise<string> {
    const stored = await keyStore.get(KEY);
    if (stored && /^[0-9a-f]{64}$/.test(stored)) return stored;
    // Without its key an old file cannot be read: start again.
    await deleteFile();
    const key = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, "0")).join(
        ""
    );
    await keyStore.set(KEY, key);
    return key;
}

async function deleteFile() {
    // There may be none.
    await SQLite.deleteDatabaseAsync(FILE).catch(() => {});
}

export async function openDatabase(): Promise<Database> {
    try {
        return await openWithKey();
    } catch (error) {
        // Only for a damaged file, or one written with another key: start again, once. Any
        // other failure (locked device, full disk) keeps the file, with its unsent messages.
        if (!/not a database|malformed/i.test(String(error))) throw error;
        await removeDatabase();
        return openWithKey();
    }
}

async function openWithKey(): Promise<Database> {
    const key = await databaseKey();
    const db = await SQLite.openDatabaseAsync(FILE);
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
    // A build without SQLCipher ignores the key and would write plain text. Never go on then.
    const cipher = await db.getFirstAsync("PRAGMA cipher_version");
    if (!cipher) {
        await db.closeAsync();
        await deleteFile();
        throw new Error("the database cannot be encrypted");
    }
    open = db;
    // Fails when the key does not fit the file.
    await db.getAllAsync("SELECT count(*) FROM sqlite_master");
    return serialized(db);
}

export async function removeDatabase(): Promise<void> {
    const db = open;
    open = null;
    await db?.closeAsync().catch(() => {});
    await deleteFile();
    await keyStore.delete(KEY);
}

/**
 * One operation at a time, so nothing lands inside another's transaction. (Expo's "exclusive"
 * transaction opens a second connection, which would not have the key.)
 */
function serialized(db: SQLite.SQLiteDatabase): Database {
    let queue: Promise<unknown> = Promise.resolve();
    const next = <T>(work: () => Promise<T>): Promise<T> => {
        const result = queue.then(work, work);
        queue = result.catch(() => {});
        return result;
    };
    const direct: Tx = {
        run: async (sql, params: Value[] = []) => void (await db.runAsync(sql, params)),
        all: <T>(sql: string, params: Value[] = []) => db.getAllAsync<T>(sql, params),
    };
    return {
        run: (sql, params) => next(() => direct.run(sql, params)),
        all: <T>(sql: string, params?: Value[]) => next(() => direct.all<T>(sql, params)),
        transaction: (work) => next(() => db.withTransactionAsync(() => work(direct))),
        close: () => next(() => db.closeAsync()),
    };
}
