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
    ["HTTPS://i.giphy.com/@a/b.gif", { url: "https://i.giphy.com/@a/b.gif", own: false }],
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
    "https://giphy.com@pictures.example/a.gif",
    "https://giphy.com:x@pictures.example/a.gif",
    "https://giphy.com?@pictures.example/a.gif",
    "https://giphy.com",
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
    /** `variant` is what the server says it sent, when it was asked for a width. */
    reply: (status: number, content?: Buffer | string, variant?: string) => Promise<void>;
    fail: (problem: string) => Promise<void>;
};

function setup(folder: FileFolder = messageFiles) {
    const asked: Asked[] = [];
    const download: Downloader = (request) => {
        type Said = { status: number; problem: string; variant?: string };
        let end: (answer: Said) => void;
        const answer = new Promise<Said>((done) => (end = done));
        asked.push({
            ...request,
            reply(status, content, variant) {
                if (content !== undefined) writeFileSync(new URL(request.to), content);
                end({ status, problem: "", variant });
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

test("the folder is trimmed again after many new bytes, not only at the start", async () => {
    const trim = jest.fn();
    let size = 1024;
    const { files, asked } = setup({ ...messageFiles, trim, size: () => size });
    const fetch = async (name: string) => {
        const done = files.load(`/media/${name}.png`, "");
        await settle();
        await asked.at(-1)!.reply(200, PNG);
        await done;
    };
    await fetch("a");
    await fetch("b");
    expect(trim.mock.calls).toEqual([[230 * 1024 * 1024]]);
    size = 30 * 1024 * 1024;
    await fetch("c");
    size = 1024;
    await fetch("d");
    await fetch("e");
    expect(trim).toHaveBeenCalledTimes(2);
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

const whole = `${BASE}${picture}`;
const copy = `${whole}?w=800`;
const COPY = Buffer.from("89504e470d0a1a0a0000000d494844520000032000000258", "hex");
const kept = async (url: string) => messageFiles.find(await keyOf(url));

test("a picture for a chat is asked for 800 wide, and the whole one only when it is opened", async () => {
    const { files, asked } = setup();
    const inChat = files.load(picture, "one.png", true, true);
    await settle();
    expect(asked[0]).toMatchObject({ url: copy, headers: { Authorization: "Bearer t1" } });
    await asked[0]!.reply(200, COPY, "w800");
    const small = await inChat;
    expect(small).toMatchObject({ picture: true, size: { width: 800, height: 600 } });
    expect(files.state(picture, true)).toEqual({ status: "ready", file: small });
    // The copy is never taken for the picture.
    expect(files.state(picture).status).toBe("none");
    const opened = files.load(picture, "one.png");
    await settle();
    expect(asked[1]!.url).toBe(whole);
    await asked[1]!.reply(200, PNG);
    const large = await opened;
    expect(large!.uri).not.toBe(small!.uri);
    expect(large!.size).toEqual({ width: 4, height: 3 });
    expect(files.state(picture, true)).toEqual({ status: "ready", file: small });

    // Both are there at the next start.
    const later = setup();
    expect(await later.files.load(picture, "", true, true)).toEqual(small);
    expect(await later.files.load(picture, "")).toEqual(large);
    expect(later.asked).toHaveLength(0);
});

test.each([
    ["a server that knows no widths", undefined],
    ["a server that answers the picture itself", "original"],
])("%s: what it sends is kept as the picture, and not fetched again", async (_, variant) => {
    const { files, asked } = setup();
    const inChat = files.load(picture, "one.png", true, true);
    await settle();
    expect(asked[0]!.url).toBe(copy);
    await asked[0]!.reply(200, PNG, variant);
    const file = await inChat;
    expect(files.state(picture, true)).toEqual({ status: "ready", file });
    expect(files.state(picture)).toEqual({ status: "ready", file });
    expect(await files.load(picture, "one.png")).toEqual(file);
    expect(asked).toHaveLength(1);
    expect(await kept(whole)).toBe(file!.uri);
    expect(await kept(copy)).toBeNull();

    const later = setup();
    expect(await later.files.load(picture, "", true, true)).toEqual(file);
    expect(later.asked).toHaveLength(0);
});

test("a picture that is here whole is shown as it is, such as one sent from here", async () => {
    const { files, asked } = setup();
    const from = new URL("sent.png", `${messageFiles.begin(await keyOf("sent"))}`).toString();
    writeFileSync(new URL(from), PNG);
    await files.keep(picture, "one.png", from);
    const file = await files.load(picture, "one.png", true, true);
    expect(file).toMatchObject({ picture: true, size: { width: 4, height: 3 } });
    expect(files.state(picture, true)).toEqual({ status: "ready", file });
    expect(asked).toHaveLength(0);
});

test("the picture that arrives for a chat leaves alone the one on its way to be opened", async () => {
    const { files, asked } = setup();
    void files.load(picture, "", true, true);
    const opened = files.load(picture, "");
    await settle();
    const [forChat, toOpen] = [copy, whole].map((url) => asked.find((one) => one.url === url)!);
    expect(asked).toHaveLength(2);
    await forChat!.reply(200, PNG, "original");
    expect(files.state(picture, true).status).toBe("ready");
    expect(files.state(picture).status).toBe("loading");
    await toOpen!.reply(200, PNG);
    expect(await opened).toMatchObject({ picture: true });
});

test("only our own server is asked for a width", async () => {
    const { files, asked } = setup();
    void files.load("https://media.giphy.com/media/a/giphy.gif", "", true, true);
    await settle();
    expect(asked[0]!.url).toBe("https://media.giphy.com/media/a/giphy.gif");
});

test("a large picture whose copy does not come: opening it shows it in the chat too", async () => {
    const { files, asked } = setup();
    void files.load(picture, "", true, true);
    await settle();
    await asked[0]!.fail("too-large");
    expect(files.state(picture, true)).toEqual({ status: "failed", problem: "too-large" });
    void files.load(picture, "");
    await settle();
    await asked[1]!.reply(200, PNG);
    expect(files.state(picture, true)).toEqual(files.state(picture));
    expect(files.state(picture, true).status).toBe("ready");
});

test("a copy the system deleted is fetched again, and one that moved out of sight waits", async () => {
    const { files, asked } = setup();
    void files.load(picture, "", true, true);
    await settle();
    await asked[0]!.reply(200, COPY, "w800");
    expect(files.lost(picture, true)).toBe(false);
    messageFiles.clear();
    expect(files.lost(picture, true)).toBe(true);
    expect(files.state(picture, true).status).toBe("none");

    for (let n = 0; n < 4; n += 1) void files.load(`/media/${n}.png`, "", true, true);
    files.leave("/media/3.png", true);
    expect(files.state("/media/3.png", true).status).toBe("none");
});

test("copies and pictures are both gone when the folder is emptied", async () => {
    const { files, asked } = setup();
    void files.load(picture, "", true, true);
    void files.load(picture, "");
    await settle();
    await asked[0]!.reply(200, COPY, "w800");
    await asked[1]!.reply(200, PNG);
    files.clear();
    expect(await kept(copy)).toBeNull();
    expect(await kept(whole)).toBeNull();
    expect(files.state(picture, true).status).toBe("none");
    expect(files.state(picture).status).toBe("none");
});

test("what the person asked for is fetched before what loads by itself", async () => {
    const { files, asked } = setup();
    for (let n = 0; n < 5; n += 1) void files.load(`/media/${n}.png`, "", true, true);
    void files.load("/media/1.png", "");
    await settle();
    expect(asked).toHaveLength(3);
    await asked[0]!.reply(200, COPY, "w800");
    expect(asked[3]!.url).toBe(`${BASE}/media/1.png`);
});

test("a stop between the answer and keeping it writes nothing more", async () => {
    let stop = async () => {};
    const begun: string[] = [];
    const folder: FileFolder = {
        ...messageFiles,
        begin(key) {
            begun.push(key);
            return messageFiles.begin(key);
        },
        async head(uri, length) {
            const head = await messageFiles.head(uri, length);
            await stop();
            return head;
        },
    };
    const { files, asked } = setup(folder);
    void files.load(picture, "", true, true);
    await settle();
    stop = async () => {
        await files.stop();
        messageFiles.clear();
    };
    // The picture itself, which would be moved to its own place.
    await asked[0]!.reply(200, PNG);
    expect(begun).toEqual([await keyOf(copy)]);
    expect(await kept(whole)).toBeNull();
});

test("fetched ahead, a picture is not asked for over mobile data, and leaves no mark", async () => {
    const { files, asked } = setup();
    const ahead = files.ahead(picture);
    await settle();
    expect(asked[0]).toMatchObject({ url: copy, spare: true });
    // As the system answers over mobile data.
    await asked[0]!.fail("network");
    expect(await ahead).toBe(false);
    expect(files.state(picture, true)).toEqual({ status: "none" });

    // Once a screen shows it, it is fetched whatever the connection is.
    void files.load(picture, "one.png", true, true);
    await settle();
    expect(asked[1]).toMatchObject({ url: copy, spare: false });
    await asked[1]!.reply(200, COPY, "w800");
    expect(files.state(picture, true)).toMatchObject({ status: "ready" });
    expect(await files.ahead(picture)).toBe(true);
    expect(asked).toHaveLength(2);
});

test("a picture that a screen wants while it is fetched ahead is not held back", async () => {
    const { files, asked } = setup();
    const ahead = files.ahead(picture);
    await settle();
    const shown = files.load(picture, "one.png", true, true);
    await asked[0]!.fail("network");
    expect(asked[1]).toMatchObject({ url: copy, spare: false });
    await asked[1]!.reply(200, COPY, "w800");
    expect(await shown).toMatchObject({ picture: true });
    expect(await ahead).toBe(true);
});

test("one that a screen waits for goes before one that is fetched ahead", async () => {
    const { files, asked } = setup();
    ["a", "b", "c"].forEach((name) => void files.load(`/media/${name}.png`, "", true));
    void files.ahead("/media/ahead.png");
    void files.load("/media/shown.png", "", true);
    await settle();
    await asked[0]!.reply(200, PNG);
    expect(asked[3]!.url).toBe(`${BASE}/media/shown.png`);
});

test("nothing of another site is fetched ahead, and that is no failure", async () => {
    const { files, asked } = setup();
    expect(await files.ahead("https://media.giphy.com/a/one.gif")).toBe(true);
    expect(await files.ahead("https://elsewhere.example/one.png")).toBe(true);
    expect(asked).toEqual([]);
});

test("a screen that shows one that waits to be fetched ahead takes it over", async () => {
    const { files, asked } = setup();
    ["a", "b", "c"].forEach((name) => void files.load(`/media/${name}.png`, "", true));
    const ahead = files.ahead("/media/ahead.png");
    void files.load("/media/other.png", "", true);
    // Not said to be loading, so the screen asks for it. Leaving it does not drop it.
    expect(files.state("/media/ahead.png", true)).toEqual({ status: "none" });
    files.leave("/media/ahead.png", true);
    void files.load("/media/ahead.png", "", true, true);
    expect(files.state("/media/ahead.png", true)).toMatchObject({ status: "loading" });
    await settle();
    await asked[0]!.reply(200, PNG);
    // It kept its place, before the one that was asked for after it.
    expect(asked[3]).toMatchObject({ url: `${BASE}/media/ahead.png?w=800`, spare: false });
    await asked[3]!.reply(200, COPY, "w800");
    expect(await ahead).toBe(true);
});

test("fetched ahead, one that is gone is no failure of the connection", async () => {
    const { files, asked } = setup();
    const ahead = files.ahead(picture);
    await settle();
    await asked[0]!.reply(404, "");
    expect(await ahead).toBe(true);
});

test("a picture goes from the device when what had it is gone", async () => {
    const { files, asked } = setup();
    const load = files.load(picture, "one.png", true);
    await settle();
    await asked[0]!.reply(200, PNG);
    await load;

    await files.drop([picture, "https://elsewhere.example/two.png"]);
    expect(files.state(picture)).toEqual({ status: "none" });
    const later = setup();
    void later.files.load(picture, "one.png");
    await settle();
    expect(later.asked).toHaveLength(1);
});
