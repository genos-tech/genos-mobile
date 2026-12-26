/**
 * The app's database files, one for each team, encrypted with SQLCipher. Their key is random, made
 * on this device and kept in the key store, so no file is readable on another device. Their folder
 * is left out of backups. Sign-out deletes the files and the key.
 */
import * as Crypto from "expo-crypto";
import { Directory, File } from "expo-file-system";
import * as SQLite from "expo-sqlite";

import type { Database, Tx, Value } from "@/features/offline/database";

import { keyStore } from "./key-store";
import { log } from "./log";
import type { TeamPlace } from "./team-place";
import { keepOutOfBackup } from "./transfer";

const HOME = "genos.db";
const KEY = "genos.database.key";
const OTHER = /^genos-team-([A-Za-z0-9-]{1,64})\.db$/;

const nameOf = (place: TeamPlace) => (place === null ? HOME : `genos-team-${place}.db`);

/** By the name of the file. */
const open = new Map<string, SQLite.SQLiteDatabase>();

const folder = () => new Directory(`file://${encodeURI(SQLite.defaultDatabaseDirectory)}`);

export interface TeamFile {
    place: TeamPlace;
    /** What it takes on the device. */
    bytes: number;
}

/** The teams that have a database here. */
export function databases(): TeamFile[] {
    if (!folder().exists) return [];
    return folder()
        .list()
        .flatMap((file): TeamFile[] => {
            const place = file.name === HOME ? null : OTHER.exec(file.name)?.[1];
            if (place === undefined || !(file instanceof File)) return [];
            return [{ place, bytes: file.size ?? 0 }];
        });
}

async function databaseKey(): Promise<string> {
    const stored = await keyStore.get(KEY);
    if (stored && /^[0-9a-f]{64}$/.test(stored)) return stored;
    // Without their key old files cannot be read: start again.
    await deleteFiles();
    const key = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, "0")).join(
        ""
    );
    await keyStore.set(KEY, key);
    return key;
}

async function deleteFile(name: string) {
    try {
        await SQLite.deleteDatabaseAsync(name);
    } catch (error) {
        // There may be none. Anything else means that the file is still there.
        if (!/not found/i.test(String(error))) throw error;
    }
}

/** All of them, also when one cannot be deleted. Rejects then. */
async function deleteFiles() {
    const names = new Set([
        HOME,
        ...open.keys(),
        ...databases().map(({ place }) => nameOf(place)),
    ]);
    const ends = await Promise.allSettled(
        [...names].map(async (name) => {
            await closeOpen(name);
            await deleteFile(name);
        })
    );
    const failed = ends.find((end) => end.status === "rejected");
    if (failed) throw failed.reason;
}

/** Expo hands out an open connection again and deletes no open file, so none may be left behind. */
async function closeOpen(name: string) {
    const db = open.get(name);
    open.delete(name);
    await db?.closeAsync().catch(() => {});
}

export async function openDatabase(place: TeamPlace): Promise<Database> {
    const name = nameOf(place);
    // Left by a start that failed, or by the team that was open before.
    await closeOpen(name);
    try {
        return await openWithKey(name);
    } catch (error) {
        // Only for a damaged file, or one written with another key: start again, once. Any
        // other failure (locked device, full disk) keeps the file, with its unsent messages.
        if (!/not a database|malformed/i.test(String(error))) throw error;
        await removeDatabase(place);
        return openWithKey(name);
    }
}

async function openWithKey(name: string): Promise<Database> {
    const key = await databaseKey();
    const db = await SQLite.openDatabaseAsync(name);
    open.set(name, db);
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
    // A build without SQLCipher ignores the key and would write plain text. Never go on then.
    const cipher = await db.getFirstAsync("PRAGMA cipher_version");
    if (!cipher) {
        await closeOpen(name);
        await deleteFile(name);
        throw new Error("the database cannot be encrypted");
    }
    // Fails when the key does not fit the file.
    await db.getAllAsync("SELECT count(*) FROM sqlite_master");
    leaveOutOfBackup();
    return serialized(db);
}

/**
 * The folder the file is in, which is there once it is open, and with it what SQLite writes next
 * to it. The app goes on when the system refuses: without the key no backup can be read.
 */
function leaveOutOfBackup() {
    try {
        keepOutOfBackup(`file://${encodeURI(SQLite.defaultDatabaseDirectory)}`);
    } catch (error) {
        log.warn("database.in_backup", { name: (error as Error).name });
    }
}

/** The database of one team. The key stays: the others need it. */
export async function removeDatabase(place: TeamPlace): Promise<void> {
    await closeOpen(nameOf(place));
    await deleteFile(nameOf(place));
}

export async function removeDatabases(): Promise<void> {
    try {
        await deleteFiles();
    } finally {
        // Without its key a file that stayed cannot be read.
        await keyStore.delete(KEY);
    }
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
