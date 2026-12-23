/** Sign-out with the app's own data layer and database code, on Node's SQLite. */
import { retryData, startData } from "@/features/data/data";
import { session } from "@/features/session/session";

import { testGrant } from "@/features/session/test-session";

import { account } from "./helpers/fake-session";
import { files, openDatabaseAsync, trouble } from "./helpers/fake-sqlite";

jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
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
    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
    await session.start(testGrant());
    const next = await startData(account);
    expect(await next!.store.unsent()).toEqual([]);
    await session.signOut();
});

test("sign-out after a start that failed and was tried again leaves nothing either", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    trouble.with = /FROM chat/;
    expect(await startData(account)).toBeNull();
    trouble.with = null;
    retryData();
    const data = await startData(account);
    await data!.store.addUnsent(unsent("u1", "c1"));

    await session.signOut();

    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
    await session.start(testGrant());
    const next = await startData(account);
    expect(await next!.store.unsent()).toEqual([]);
    await session.signOut();
});

test("a file that cannot be deleted is not taken for deleted, and has no key any more", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    await startData(account);
    const other = await openDatabaseAsync("genos.db");
    await session.signOut();
    // The mark makes the next start finish it.
    expect([...keyStore.values.keys()]).toEqual(["genos.session.wipe"]);
    await other.closeAsync();
    await session.restore();
    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
});
