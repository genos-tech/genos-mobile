/** Sign-out with the app's own data layer and database code, on Node's SQLite. */
import { Directory, Paths } from "expo-file-system";

import { retryData, startData } from "@/features/data/data";
import { session } from "@/features/session/session";

import { testGrant } from "@/features/session/test-session";

import { account } from "./helpers/fake-session";
import { files, openDatabaseAsync, trouble } from "./helpers/fake-sqlite";

jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    CryptoDigestAlgorithm: {},
    CryptoEncoding: {},
    digestStringAsync: async (_: string, text: string) =>
        jest.requireActual("node:crypto").createHash("sha256").update(text).digest("hex"),
    randomUUID: () => "id",
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: null },
}));
let mockAnswer: { status: number; problem: string } | null;
const mockEnds: ((answer: { status: number; problem: string }) => void)[] = [];
jest.mock("@/platform/transfer", () => ({
    download: ({ to }: { to: string }) => {
        jest.requireActual("node:fs").writeFileSync(new URL(to), "%PDF-1.7");
        return {
            answer: new Promise((end) => (mockAnswer ? end(mockAnswer) : mockEnds.push(end))),
            cancel: () =>
                mockEnds.splice(0).forEach((end) => end({ status: 0, problem: "cancelled" })),
        };
    },
}));
beforeEach(() => {
    mockAnswer = { status: 200, problem: "" };
});

/** The files of messages that are on the device. */
const kept = () => {
    const folder = new Directory(Paths.cache, "message-files");
    return folder.exists ? folder.list().length : 0;
};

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

test("the files of messages go at sign-out, also one that is still on its way", async () => {
    jest.spyOn(session, "accessToken").mockResolvedValue("token");
    await session.start(testGrant());
    const data = await startData(account);
    expect(await data!.files.load("/media/a.pdf", "a.pdf")).toMatchObject({ viewable: true });
    mockAnswer = null;
    const waiting = data!.files.load("/media/b.pdf", "b.pdf");
    await new Promise((done) => setTimeout(done, 5));
    expect(kept()).toBe(2);
    await session.signOut();
    expect(await waiting).toBeNull();
    expect(kept()).toBe(0);
});

test("the files go too when the app was closed in the middle of a sign-out", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    new Directory(Paths.cache, "message-files", "left").create({ intermediates: true });
    await keyStore.set("genos.session.wipe", "1");
    await session.restore();
    expect(kept()).toBe(0);
});

test("a chat that is taken away takes the files with it", async () => {
    jest.spyOn(session, "accessToken").mockResolvedValue("token");
    await session.start(testGrant());
    const data = await startData(account);
    await data!.files.load("/media/a.pdf", "a.pdf");
    expect(kept()).toBe(1);
    await data!.store.forget("c1");
    expect(kept()).toBe(0);
    await session.signOut();
});
