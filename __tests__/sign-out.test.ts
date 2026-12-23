/** Sign-out with the app's own data layer and database code, on Node's SQLite. */
import { startData } from "@/features/data/data";
import { session } from "@/features/session/session";

import { testGrant } from "@/features/session/test-session";

import { account } from "./helpers/fake-session";
import { files } from "./helpers/fake-sqlite";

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
