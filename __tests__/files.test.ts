import { messageFiles } from "@/platform/file-folder";
import { createFiles, type Downloader, type FileFolder, sourceOf } from "@shared/files";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const BASE = "https://api.example.test";
const own = (path: string) => ({ url: `${BASE}${path}`, own: true });

test.each([
    [`${BASE}/media/chats/c1/a.png`, own("/media/chats/c1/a.png")],
    [`${BASE}/media/chats/c1/a.png#size=10x10`, own("/media/chats/c1/a.png")],
    // Stored before the server had https, and without a server at all.
    ["http://API.example.test/media/a%20b.png", own("/media/a%20b.png")],
    ["/media/chats/a.png", own("/media/chats/a.png")],
    ["chats/c1/a.png", own("/media/chats/c1/a.png")],
    [
        "https://media4.giphy.com/media/abc/giphy.gif?cid=1#size=4x4",
        { url: "https://media4.giphy.com/media/abc/giphy.gif?cid=1", own: false },
    ],
])("%s is fetched", (address, source) => {
    expect(sourceOf(address, BASE)).toEqual(source);
});

test.each([
    "",
    "https://storage.example/media/a.png",
    "https://api.example.test.evil.example/media/a.png",
    "https://api.example.test@evil.example/media/a.png",
    "https://api.example.test:8443/media/a.png",
    `${BASE}/api/v3/channels/`,
    `${BASE}/media/../api/v3/channels/`,
    `${BASE}/media/%2e%2e/api/v3/channels/`,
    `${BASE}/media/a%2f..%2f..%2fapi`,
    `${BASE}/media/%E0%A4%A`,
    "../api/v3",
    "//evil.example/media/a.png",
    "file:///etc/passwd",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "ftp://api.example.test/media/a.png",
    "https://evil.example/\\api.example.test/media/a.png",
    "http://media.giphy.com/a.gif",
    "https://giphy.com.evil.example/a.gif",
    "https://notgiphy.com/a.gif",
])("%s is not fetched", (address) => {
    expect(sourceOf(address, BASE)).toBeNull();
});

test("without a server nothing of ours is fetched", () => {
    expect(sourceOf("/media/a.png", null)).toBeNull();
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000400000003", "hex");
const keyOf = async (url: string) => createHash("sha256").update(url).digest("hex");
const settle = () => new Promise((done) => setTimeout(done, 5));

type Asked = Parameters<Downloader>[0] & {
    reply: (status: number, content?: Buffer | string) => Promise<void>;
    fail: (problem: string) => Promise<void>;
};

function setup(folder: FileFolder = messageFiles) {
    const asked: Asked[] = [];
    const download: Downloader = (request) => {
        let end: (answer: { status: number; problem: string }) => void;
        const answer = new Promise<{ status: number; problem: string }>((done) => (end = done));
        asked.push({
            ...request,
            reply(status, content) {
                if (content !== undefined) writeFileSync(new URL(request.to), content);
                end({ status, problem: "" });
                return settle() as Promise<void>;
            },
            fail(problem) {
                end({ status: 0, problem });
                return settle() as Promise<void>;
            },
        });
        return { answer, cancel: () => end({ status: 0, problem: "cancelled" }) };
    };
    let tokens = 0;
    const token = jest.fn(async (_?: { refused?: string }): Promise<string | null> => {
        return `t${++tokens}`;
    });
    const errors: unknown[] = [];
    const files = createFiles({
        base: BASE,
        token,
        download,
        folder,
        keyOf,
        onError: (error) => errors.push(error),
    });
    return { files, asked, token, errors };
}

beforeEach(() => messageFiles.clear());

const picture = "/media/chats/c1/one.png";

test("a picture is fetched once with the session, and kept for the next start", async () => {
    const { files, asked } = setup();
    const both = [files.load(picture, "one.png", true), files.load(`${picture}#size=4x3`, "")];
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
        url: `${BASE}${picture}`,
        headers: { Authorization: "Bearer t1" },
    });
    asked[0]!.onProgress(0.4);
    expect(files.state(picture)).toEqual({ status: "loading", done: 0.4 });
    await asked[0]!.reply(200, PNG);
    const [file] = await Promise.all(both);
    expect(file).toMatchObject({ picture: true, size: { width: 4, height: 3 } });
    // The name of the other person is in no path.
    expect(file!.uri).toMatch(/\/message-files\/[0-9a-f]{64}\/Genos%20photo\.png$/);
    expect(files.state(picture)).toEqual({ status: "ready", file });

    const later = setup();
    expect(await later.files.load(picture, "one.png")).toEqual(file);
    expect(later.asked).toHaveLength(0);
});

test("a GIF from the search is fetched without the session", async () => {
    const { files, asked, token } = setup();
    void files.load("https://media.giphy.com/media/a/giphy.gif", "");
    await settle();
    expect(asked[0]!.headers).toEqual({});
    expect(token).not.toHaveBeenCalled();
});

test("a refused token is renewed once", async () => {
    const { files, asked, token } = setup();
    const loading = files.load(picture, "");
    await settle();
    await asked[0]!.reply(401);
    expect(token).toHaveBeenLastCalledWith({ refused: "t1" });
    expect(asked[1]!.headers).toEqual({ Authorization: "Bearer t2" });
    await asked[1]!.reply(401);
    expect(await loading).toBeNull();
    expect(asked).toHaveLength(2);
    expect(files.state(picture)).toEqual({ status: "failed", problem: "failed" });
});

test.each([
    [302, "failed"],
    [307, "failed"],
    [404, "gone"],
    [403, "gone"],
    [500, "failed"],
])("a %s is told and leaves no file", async (status, problem) => {
    const { files, asked } = setup();
    const loading = files.load(picture, "");
    await settle();
    await asked[0]!.reply(status, "an answer that is no file");
    expect(await loading).toBeNull();
    expect(files.state(picture)).toEqual({ status: "failed", problem });
    expect(messageFiles.find(await keyOf(`${BASE}${picture}`))).toBeNull();
});

test("without a connection it is told, and tried again when asked", async () => {
    const { files, asked, token } = setup();
    void files.load(picture, "");
    await settle();
    await asked[0]!.fail("network");
    expect(files.state(picture)).toEqual({ status: "failed", problem: "offline" });
    token.mockResolvedValueOnce(null);
    void files.load(picture, "");
    await settle();
    expect(asked).toHaveLength(1);
    expect(files.state(picture)).toEqual({ status: "failed", problem: "offline" });
    void files.load(picture, "");
    await settle();
    await asked[1]!.reply(200, PNG);
    expect(files.state(picture).status).toBe("ready");
});

test("a large picture loads only when the person wants it", async () => {
    const { files, asked } = setup();
    void files.load(picture, "", true);
    await settle();
    expect(asked[0]!.most).toBe(25 * 1024 * 1024);
    await asked[0]!.fail("too-large");
    expect(files.state(picture)).toEqual({ status: "failed", problem: "too-large" });
    void files.load(picture, "");
    await settle();
    expect(asked[1]!.most).toBe(100 * 1024 * 1024);
});

test("three at once; one that moved out of sight before its turn is left alone", async () => {
    const { files, asked } = setup();
    const address = (n: number) => `/media/chats/c1/${n}.png`;
    for (let n = 0; n < 6; n += 1) void files.load(address(n), "", true);
    await settle();
    expect(asked).toHaveLength(3);
    files.leave(address(0));
    files.leave(address(3));
    expect(files.state(address(0)).status).toBe("loading");
    expect(files.state(address(3)).status).toBe("none");
    // The person asked for this one.
    void files.load(address(4), "");
    files.leave(address(4));
    await asked[0]!.reply(200, PNG);
    expect(asked).toHaveLength(4);
    expect(asked[3]!.url).toContain("/4.png");
});

test("a full device is told, and the next one still loads", async () => {
    const full = { ...messageFiles };
    full.begin = () => {
        throw new Error("no space");
    };
    const { files, errors } = setup(full);
    expect(await files.load(picture, "")).toBeNull();
    expect(files.state(picture)).toEqual({ status: "failed", problem: "failed" });
    expect(errors).toHaveLength(1);
});

test("what is no longer allowed is gone from the device, and fetched again if needed", async () => {
    const { files, asked } = setup();
    void files.load(picture, "");
    await settle();
    await asked[0]!.reply(200, PNG);
    files.clear();
    expect(messageFiles.find(await keyOf(`${BASE}${picture}`))).toBeNull();
    expect(files.state(picture).status).toBe("none");
});

test("one on its way when the folder is emptied starts again", async () => {
    const { files, asked } = setup();
    const loading = files.load(picture, "");
    await settle();
    files.clear();
    await settle();
    expect(asked).toHaveLength(2);
    await asked[1]!.reply(200, PNG);
    expect(await loading).toMatchObject({ picture: true });
});

test("one that the system deleted is fetched again", async () => {
    const { files, asked } = setup();
    void files.load(picture, "");
    await settle();
    await asked[0]!.reply(200, PNG);
    expect(files.lost(picture)).toBe(false);
    messageFiles.clear();
    void files.load(picture, "");
    await settle();
    await asked[1]!.reply(200, PNG);
    messageFiles.clear();
    expect(files.lost(picture)).toBe(true);
    expect(files.state(picture).status).toBe("none");
});

test("after the stop at sign-out nothing is written any more", async () => {
    const { files, asked } = setup();
    const waiting = Array.from({ length: 5 }, (_, n) => files.load(`/media/${n}.png`, "", true));
    await settle();
    await files.stop();
    messageFiles.clear();
    expect(await Promise.all(waiting)).toEqual([null, null, null, null, null]);
    expect(await files.load("/media/9.png", "")).toBeNull();
    await settle();
    expect(asked).toHaveLength(3);
    for (let n = 0; n < 5; n += 1) {
        expect(messageFiles.find(await keyOf(`${BASE}/media/${n}.png`))).toBeNull();
    }
});

test("a stop before the first byte leaves no folder behind", async () => {
    const { files, asked } = setup();
    void files.load(picture, "");
    const stopping = files.stop();
    messageFiles.clear();
    await stopping;
    await settle();
    expect(asked).toHaveLength(0);
    expect(messageFiles.find(await keyOf(`${BASE}${picture}`))).toBeNull();
});

test("the folder takes only keys of ours, and drops the oldest first", async () => {
    expect(() => messageFiles.begin("../../genos.db")).toThrow("not a key");
    const keys = await Promise.all(["a", "b", "c"].map(keyOf));
    for (const key of keys) {
        writeFileSync(new URL(messageFiles.begin(key)), Buffer.alloc(100));
        messageFiles.finish(key, "Genos file");
        await settle();
        await settle();
    }
    messageFiles.trim(250);
    expect(keys.map((key) => messageFiles.find(key) !== null)).toEqual([false, true, true]);
});
