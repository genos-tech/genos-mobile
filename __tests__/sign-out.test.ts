/** Sign-out with the app's own data layer and database code, on Node's SQLite. */
import { startData } from "@/features/data/data";
import { session } from "@/features/session/session";

import { testGrant } from "@/features/session/test-session";

import { account } from "./helpers/fake-session";

/** Database files that exist, by name. */
const mockFiles = new Map<string, import("node:sqlite").DatabaseSync>();

jest.mock("expo-sqlite", () => {
    const { DatabaseSync } = jest.requireActual("node:sqlite");
    return {
        deleteDatabaseAsync: async (name: string) => void mockFiles.delete(name),
        openDatabaseAsync: async (name: string) => {
            const db = mockFiles.get(name) ?? new DatabaseSync(":memory:");
            mockFiles.set(name, db);
            return {
                execAsync: async () => {},
                getFirstAsync: async () => ({ cipher_version: "4" }),
                getAllAsync: async (sql: string, params: string[] = []) =>
                    db.prepare(sql).all(...params),
                runAsync: async (sql: string, params: string[] = []) =>
                    db.prepare(sql).run(...params),
                withTransactionAsync: async (work: () => Promise<void>) => work(),
                closeAsync: async () => {},
            };
        },
    };
});
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    randomUUID: () => "id",
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const unsent = (correlationId: string, channelId: string) => ({
    correlationId,
    channelId,
    parentId: null,
    body: [],
    bodyText: "typed here",
    createdAt: 1,
    failed: false,
});

test("sign-out leaves nothing on the device, unsent text of removed chats too", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    const data = await startData(account);
    await data!.store.addUnsent(unsent("u1", "c1"));
    await data!.store.addUnsent(unsent("u2", "c2"));
    await data!.store.forget("c1");
    expect(await data!.store.unsent()).toHaveLength(2);
    const forget = jest.spyOn(data!.store, "forget");

    await session.signOut();

    expect(forget).not.toHaveBeenCalled();
    expect(mockFiles.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
    await session.start(testGrant());
    const next = await startData(account);
    expect(await next!.store.unsent()).toEqual([]);
    await session.signOut();
});
