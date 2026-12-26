/** Sign-out with the app's own data layer and database code, on Node's SQLite. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { Directory, Paths } from "expo-file-system";

import { retryData, startData } from "@/features/data/data";
import { session } from "@/features/session/session";

import { testGrant } from "@/features/session/test-session";

import { account } from "./helpers/fake-session";
import {
    defaultDatabaseDirectory,
    files,
    openDatabaseAsync,
    trouble,
} from "./helpers/fake-sqlite";

jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    CryptoDigestAlgorithm: {},
    CryptoEncoding: {},
    digestStringAsync: async (_: string, text: string) =>
        jest.requireActual("node:crypto").createHash("sha256").update(text).digest("hex"),
    randomUUID: () => jest.requireActual("node:crypto").randomUUID(),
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
const mockLeftOut: string[] = [];
jest.mock("@/platform/transfer", () => ({
    keepOutOfBackup: (folder: string) => mockLeftOut.push(folder),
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

test("sign-out leaves no picture of a web page, also not one taken as the person signs out", async () => {
    await session.start(testGrant());
    const data = await startData(account);
    const image = { png: "AAAA", width: 1, height: 1, look: "light:1", title: "" };
    const board = "/app/workspace/tasks/project/1?team=t&lang=en&view=board";
    expect(await data!.pagePictures.keep(board, image)).toBe(true);
    expect(await data!.pagePictures.read(board)).toEqual(image);

    await session.signOut();
    expect(files.size).toBe(0);
    expect(await data!.pagePictures.keep(board, image)).toBe(false);
    expect(files.size).toBe(0);

    await session.start(testGrant());
    const next = await startData(account);
    expect(await next!.pagePictures.read(board)).toBeNull();
    await session.signOut();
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

test("the database is left out of backups", async () => {
    await session.start(testGrant());
    await startData(account);
    expect(mockLeftOut).toContain(`file://${encodeURI(defaultDatabaseDirectory)}`);
    await session.signOut();
});

test("another team starts with nothing of the one before", async () => {
    jest.spyOn(session, "accessToken").mockResolvedValue("token");
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    const data = await startData(account);
    const at = "2026-12-01T00:00:00Z";
    await data!.store.save({
        id: "m1",
        channelId: "c1",
        bodyText: "written for one team",
        body: [],
        tsSent: at,
        tsUpdated: at,
    } as never);
    await data!.store.addUnsent(unsent("u1", "c1"));
    await data!.store.setDraft("c1", "half typed");
    await data!.store.putTaskPage("task:7", 1, { task: { projectId: 1 } });
    await data!.store.putTaskPage("note:personal:9", 1, { title: "A plan", body: [] });
    await data!.files.load("/media/a.pdf", "a.pdf");
    expect(kept()).toBe(1);

    const grant = testGrant();
    await session.start({ ...grant, account: { ...grant.account, teamId: "other-team" } });

    expect(kept()).toBe(0);
    const next = await startData({ ...account, teamId: "other-team" });
    expect(await next!.store.byIds(["m1"])).toEqual([]);
    expect(await next!.store.unsent()).toEqual([]);
    expect(await next!.store.drafts()).toEqual({});
    expect(await next!.store.taskPage("task:7")).toBeNull();
    expect(await next!.noteCopies.read("personal", "9")).toBeNull();
    await session.signOut();
    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
});

/** What the pickers leave when the app is closed before their files are in a message. */
const container = dirname(String(Paths.document));
const leftByPickers = [
    "tmp/dev.genosai.app.dev-Inbox/hours.pdf",
    "tmp/dev.genosai.app.dev-Inbox/talk.key/slide.xml",
    "cache/picked/1-1/plan.pdf",
    "cache/ImagePicker/a.jpg",
    "cache/ImageManipulator/b.jpg",
].map((file) => join(container, file));
/** Not from a picker, so not theirs to delete. */
const others = ["tmp/ReactNative/c.png", "tmp/Inbox.txt", "doc/Inbox/d.pdf"].map((file) =>
    join(container, file)
);
const write = (files: string[]) =>
    files.forEach((file) => {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "x");
    });

test("sign-out deletes what the pickers left, and nothing else", async () => {
    await session.start(testGrant());
    await startData(account);
    write([...leftByPickers, ...others]);
    await session.signOut();
    expect(leftByPickers.filter(existsSync)).toEqual([]);
    expect(others.filter(existsSync)).toEqual(others);
});

test("the next start deletes it too, and keeps what a message still needs", async () => {
    await session.start(testGrant());
    const waiting = join(container, "doc/outgoing");
    write([...leftByPickers, ...others]);
    const data = await startData(account);
    expect(data).not.toBeNull();
    expect(leftByPickers.filter(existsSync)).toEqual([]);
    expect(others.filter(existsSync)).toEqual(others);
    write([join(container, "cache/new.pdf")]);
    const uri = new URL(`file://${join(container, "cache/new.pdf")}`).href;
    await data!.outgoing.add("c1", [{ uri, name: "new.pdf", mime: "application/pdf" }]);
    expect(data!.outgoing.chosen("c1")).toHaveLength(1);
    expect(existsSync(waiting)).toBe(true);
    await session.signOut();
    expect(existsSync(waiting)).toBe(false);
});

test("one folder that cannot be deleted does not keep the others", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    await startData(account);
    write(leftByPickers);
    const remove = Directory.prototype.delete;
    const stuck = jest.spyOn(Directory.prototype, "delete").mockImplementation(function (
        this: Directory
    ) {
        if (this.name === "picked") throw new Error("busy");
        remove.call(this);
    });
    await session.signOut();
    stuck.mockRestore();
    expect(leftByPickers.filter(existsSync)).toEqual([leftByPickers[2]]);
    expect(files.size).toBe(0);
    // The mark makes the next start finish it.
    expect([...keyStore.values.keys()]).toEqual(["genos.session.wipe"]);
    await session.restore();
    expect(leftByPickers.filter(existsSync)).toEqual([]);
});

test("a part that cannot be stopped keeps nothing here, also when it still writes", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    const data = await startData(account);
    await data!.store.addUnsent(unsent("u1", "c1"));
    write(leftByPickers);
    jest.spyOn(data!.files, "stop").mockImplementation(() => {
        throw new Error("stuck");
    });
    const next = jest.spyOn(data!.outgoing, "stop");
    // It writes once more, to a folder that was deleted already.
    const late = join(container, "cache/picked/2-2/late.pdf");
    const remove = Directory.prototype.delete;
    let written = 0;
    const deleting = jest.spyOn(Directory.prototype, "delete").mockImplementation(function (
        this: Directory
    ) {
        remove.call(this);
        if (this.name === "ImageManipulator" && (written += 1) === 1) write([late]);
    });
    await session.signOut();
    deleting.mockRestore();
    expect(next).toHaveBeenCalled();
    expect(written).toBe(1);
    expect([...leftByPickers, late].filter(existsSync)).toEqual([]);
    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual([]);
});

test("a temporary folder that cannot be read does not keep the other folders", async () => {
    const { keyStore } = jest.requireMock("@/platform/key-store");
    await session.start(testGrant());
    await startData(account);
    write(leftByPickers);
    const list = Directory.prototype.list;
    const stuck = jest.spyOn(Directory.prototype, "list").mockImplementation(function (
        this: Directory
    ) {
        if (this.name === "tmp") throw new Error("busy");
        return list.call(this);
    });
    await session.signOut();
    stuck.mockRestore();
    expect(leftByPickers.filter(existsSync)).toEqual(leftByPickers.slice(0, 2));
    expect(files.size).toBe(0);
    expect([...keyStore.values.keys()]).toEqual(["genos.session.wipe"]);
    await session.restore();
    expect(leftByPickers.filter(existsSync)).toEqual([]);
});
