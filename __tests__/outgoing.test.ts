/** @jest-environment node */
/** From the picker to the message on the server, with the store, the folder and the sync as built. */
import { Directory, File, Paths } from "expo-file-system";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { createStore, migrate } from "@/features/offline/store";
import { deleteOutgoingFiles, outgoingFiles } from "@/platform/outgoing-folder";
import type { Message } from "@shared/messages";
import {
    createOutgoing,
    type Picked,
    type Uploader,
    withFiles,
    withFilesHere,
} from "@shared/outgoing";
import { createSync } from "@shared/sync";

import { nodeDatabase } from "./helpers/node-database";

jest.mock("@/platform/transfer", () => ({ keepOutOfBackup: jest.fn() }));

const BASE = "https://api.example.test";
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000400000003", "hex");
const settle = () => new Promise((done) => setImmediate(() => setImmediate(done)));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let made = 0;
function picked(name: string, content: Buffer | string = PNG, mime = "image/png"): Picked {
    const uri = join(String(Paths.cache), `picked-${++made}`);
    new Directory(Paths.cache).create();
    writeFileSync(uri, content);
    return { uri, name, mime, ...(mime.startsWith("image/") && { width: 4, height: 3 }) };
}

const stops: (() => void)[] = [];
beforeEach(() => {
    deleteOutgoingFiles();
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
});
afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
});

async function setup(db = nodeDatabase()) {
    await migrate(db);
    const store = createStore(db);
    let ids = Math.floor(Math.random() * 1e9);
    const newId = () => id(++ids);
    /** What was asked of the server, in order. */
    const log: string[] = [];
    const net = {
        up: true,
        answers: [] as [number, unknown][],
        hold: false,
        limit: 25 as number | null,
        failing: "",
    };
    const held: (() => void)[] = [];
    const headers: Record<string, string>[] = [];
    const upload: Uploader = ({ url, name, headers: sent, onProgress }) => {
        log.push(`upload ${name}`);
        headers.push(sent);
        expect(url).toMatch(/^https:\/\/api\.example\.test\/api\/v3\/channels\/c[12]\/uploads\/$/);
        let end = (_: { status: number; problem: string; body: string }) => {};
        const answer = new Promise<{ status: number; problem: string; body: string }>((done) => {
            end = done;
        });
        const go = () => {
            if (!net.up || net.failing === name)
                return end({ status: 0, problem: "network", body: "" });
            const [status, body] = net.answers.shift() ?? [
                201,
                { url: `${BASE}/media/chats/c1/${name}` },
            ];
            end({
                status,
                problem: "",
                body: typeof body === "string" ? body : JSON.stringify(body),
            });
        };
        onProgress(0.5);
        if (net.hold) held.push(go);
        else go();
        return { answer, cancel: () => end({ status: 0, problem: "cancelled", body: "" }) };
    };
    const token = jest.fn(async (_?: { refused?: string }): Promise<string | null> => "t1");
    const uploaded: string[] = [];
    const outgoing = createOutgoing({
        base: BASE,
        token,
        upload,
        folder: outgoingFiles(null),
        store,
        newId,
        limitMb: async () => net.limit,
        onUploaded: (url) => uploaded.push(url),
    });
    await outgoing.open();
    store.onChange(({ kind }) => {
        if (kind === "confirmed" || kind === "unsent") void outgoing.tidy();
    });
    const sent: Record<string, unknown>[] = [];
    const sync = createSync({
        store,
        api: {
            get: async <T>() => ({}) as T,
            post: async <T>() => ({}) as T,
            put: async <T>() => ({}) as T,
            delete: async () => {},
        },
        send: async (_, payload) => {
            const message = payload as Record<string, unknown>;
            log.push(`send ${message.body_text || "files"}`);
            if (!net.up) return null;
            sent.push(message);
            const data: Message = {
                id: `m${sent.length}`,
                channelId: String(message.channel_id),
                isThreadReply: false,
                tsSent: "2026-12-01T10:00:00Z",
                tsUpdated: "2026-12-01T10:00:00Z",
                deletedAt: null,
                body: message.body,
            };
            return { ok: true, data };
        },
        userId: "me",
        newId,
        upload: outgoing.upload,
    });
    const stop = async () => {
        sync.stop();
        await outgoing.stop();
    };
    stops.push(stop);
    const write = async (text = "", channelId = "c1") => {
        const chosen = outgoing.take(channelId);
        await sync.write(
            { channelId, parentId: null, body: [], bodyText: text, attachments: chosen.files },
            chosen.kept
        );
        await settle();
        await settle();
    };
    const next = async (ms: number) => {
        jest.advanceTimersByTime(ms);
        for (let i = 0; i < 6; i += 1) await settle();
    };
    return {
        db,
        store,
        outgoing,
        sync,
        log,
        net,
        held,
        token,
        headers,
        uploaded,
        sent,
        write,
        next,
        stop,
    };
}

test("the files go first, one by one, then the message with the blocks of the web app", async () => {
    const { outgoing, write, log, sent, store, uploaded } = await setup();
    await outgoing.add("c1", [
        picked("one.png"),
        picked("hours.pdf", "%PDF-1.7", "application/pdf"),
    ]);
    expect(outgoing.chosen("c1").map(({ name }) => name)).toEqual(["one.png", "hours.pdf"]);
    await write("Look");
    expect(log).toEqual(["upload one.png", "upload hours.pdf", "send Look"]);
    expect(sent[0]!.body).toEqual([
        {
            type: "image",
            props: { url: `${BASE}/media/chats/c1/one.png#size=4x3`, name: "one.png" },
            children: [],
        },
        {
            type: "file",
            props: { url: `${BASE}/media/chats/c1/hours.pdf`, name: "hours.pdf" },
            children: [],
        },
    ]);
    expect(uploaded).toHaveLength(2);
    expect(outgoing.chosen("c1")).toEqual([]);
    expect(await store.unsent()).toEqual([]);
    // Nothing stays behind.
    expect(outgoingFiles(null).ids()).toEqual([]);
});

test("a break: what is on the server is not sent again, and the message goes once", async () => {
    const { outgoing, write, log, net, next, sent } = await setup();
    await outgoing.add("c1", [picked("one.png"), picked("two.png")]);
    net.answers = [
        [201, { url: `${BASE}/media/chats/c1/one.png` }],
        [502, "<html>"],
    ];
    await write();
    expect(sent).toEqual([]);
    net.up = false;
    await next(5_000);
    expect(sent).toEqual([]);
    net.up = true;
    await next(10_000);
    expect(log.filter((line) => line === "upload one.png")).toHaveLength(1);
    expect(log.filter((line) => line === "upload two.png")).toHaveLength(3);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0]!.body)).not.toContain("outgoing:");
});

test("closed in the middle: the next start goes on where it was", async () => {
    const first = await setup();
    await first.outgoing.add("c1", [picked("one.png"), picked("two.png")]);
    first.net.answers = [
        [201, { url: `${BASE}/media/chats/c1/one.png` }],
        [500, ""],
    ];
    await first.write("Two pictures");
    await first.stop();
    const { sync, log, sent, next } = await setup(first.db);
    await sync.flush();
    await next(0);
    expect(log).toEqual(["upload two.png", "send Two pictures"]);
    expect(JSON.stringify(sent[0]!.body)).toContain("one.png#size=4x3");
    expect(first.sent).toEqual([]);
});

test("what is chosen is there at the next start, but not when its message was written", async () => {
    const first = await setup();
    await first.outgoing.add("c1", [picked("one.png")]);
    first.net.up = false;
    // Closed before the field was emptied on the device.
    const { files } = first.outgoing.take("c1");
    const again = await setup(first.db);
    expect(again.outgoing.chosen("c1")).toEqual(files);
    await first.sync.write({
        channelId: "c1",
        parentId: null,
        body: [],
        bodyText: "",
        attachments: files,
    });
    await settle();
    const { outgoing } = await setup(first.db);
    expect(outgoing.chosen("c1")).toEqual([]);
    expect(outgoing.uri(files[0]!.id)).not.toBeNull();
});

test("a file that is too large is told before anything is sent", async () => {
    const { outgoing, net, log } = await setup();
    net.limit = 1;
    const large = picked("large.bin", Buffer.alloc(1024 * 1024 + 1), "application/octet-stream");
    const result = await outgoing.add("c1", [large, picked("small.png")]);
    expect(result).toEqual({ tooLarge: ["large.bin"], tooMany: false, limit: 1 });
    expect(outgoing.chosen("c1").map(({ name }) => name)).toEqual(["small.png"]);
    expect(outgoingFiles(null).ids()).toHaveLength(1);
    expect(log).toEqual([]);
});

test("not more than ten for one message", async () => {
    const { outgoing } = await setup();
    const result = await outgoing.add(
        "c1",
        Array.from({ length: 12 }, (_, n) => picked(`${n}.png`))
    );
    expect(result.tooMany).toBe(true);
    expect(outgoing.chosen("c1")).toHaveLength(10);
});

test("the server's own limit ends it, and says how much; the text after it still goes", async () => {
    const { outgoing, write, net, store, log, next } = await setup();
    net.limit = null;
    await outgoing.add("c1", [picked("one.png")]);
    net.answers = [[413, { error: "x", category: "upload_size", limit_mb: 5 }]];
    await write("Picture");
    await write("Text");
    await next(0);
    const [failed, ...rest] = await store.unsent();
    expect(failed).toMatchObject({
        failed: true,
        problem: { kind: "too-large", limitMb: 5 },
        bodyText: "Picture",
    });
    expect(rest).toEqual([]);
    expect(log).toEqual(["upload one.png", "send Text"]);
    expect(await outgoing.limit()).toBe(5);
});

test.each([
    [413, { category: "upload_storage", limit_reached: true }, "full"],
    [413, { category: "upload_storage_deleted", limit_reached: true }, "deleted"],
    [507, { code: "storage_full" }, "server"],
])(
    "no room (%s) is not said to be a large file, and can be sent again",
    async (status, said, why) => {
        const { outgoing, write, net, store, next } = await setup();
        await outgoing.add("c1", [picked("one.png")]);
        net.answers = [[status, { error: "x", ...said }]];
        await write("Picture");
        await next(0);
        const [failed] = await store.unsent();
        expect(failed).toMatchObject({ failed: true, problem: { kind: "no-room", why } });
        // The file is still here for when there is room.
        expect(failed?.attachments).toHaveLength(1);
        expect(await outgoing.limit()).not.toBe(0);
    }
);

test("a cropped photo the server cannot process is told apart", async () => {
    const { outgoing, write, net, store, next } = await setup();
    await outgoing.add("c1", [picked("one.heic")]);
    net.answers = [[422, { error: "x", code: "picture_cropped" }]];
    await write("Picture");
    await next(0);
    expect((await store.unsent())[0]).toMatchObject({
        failed: true,
        problem: { kind: "cropped" },
    });
});

test.each([
    [404, { error: "Not found" }, true],
    [403, { detail: "No" }, true],
    // An archived chat.
    [409, { error: "Archived" }, true],
    // Something between the app and the server.
    [404, "<html>", false],
    [302, "", false],
    [429, {}, false],
    [201, { url: "javascript:alert(1)" }, false],
])("an answer %s %j is final: %s", async (status, body, final) => {
    const { outgoing, write, net, store } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.answers = [[status, body]];
    await write();
    expect(await store.unsent()).toMatchObject([{ failed: final }]);
});

test("a refused token is renewed once; the session goes to our server only", async () => {
    const { outgoing, write, net, token, headers, sent } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.answers = [[401, {}]];
    token.mockImplementation(async (options) => (options?.refused ? "t2" : "t1"));
    await write();
    expect(token).toHaveBeenLastCalledWith({ refused: "t1" });
    expect(headers.map((sentHeaders) => sentHeaders.Authorization)).toEqual([
        "Bearer t1",
        "Bearer t2",
    ]);
    expect(sent).toHaveLength(1);
});

test("a large file does not hold back another chat, and can be taken back", async () => {
    const { outgoing, write, net, held, log, store, next, sent } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.hold = true;
    await write("Picture");
    await write("Other chat", "c2");
    await write("Same chat");
    expect(log).toEqual(["upload one.png", "send Other chat"]);
    const [message] = await store.unsent();
    expect(outgoing.progress(message!.attachments!)).toBe(0.5);
    await store.removeUnsent(message!.correlationId, false);
    await next(0);
    expect(held).toHaveLength(1);
    expect(outgoingFiles(null).ids()).toEqual([]);
    expect(sent.map(({ body_text: text }) => text)).toEqual(["Other chat", "Same chat"]);
});

test("one whose files are all on the server is not taken back any more", async () => {
    const { store } = await setup();
    const file = { id: id(1), name: "a", mime: "a/b", size: 1, picture: false, viewable: false };
    const attachments = [{ ...file, url: "https://a.example/x" }];
    const message = { channelId: "c1", parentId: null, body: [], bodyText: "", createdAt: 1 };
    await store.addUnsent({ ...message, correlationId: "u1", failed: false, attachments });
    await store.removeUnsent("u1", false);
    expect(await store.unsent()).toHaveLength(1);
    await store.removeUnsent("u1");
    expect(await store.unsent()).toEqual([]);
});

test("a file that is gone from the device ends its message, and says so", async () => {
    const { outgoing, sync, net, store, next } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.up = false;
    const chosen = outgoing.take("c1");
    const write = { channelId: "c1", parentId: null, body: [], bodyText: "" };
    await sync.write({ ...write, attachments: chosen.files }, chosen.kept);
    await next(0);
    deleteOutgoingFiles();
    await next(5_000);
    expect(await store.unsent()).toMatchObject([{ failed: true, problem: { kind: "missing" } }]);
});

test("a chosen file can be removed; it can be drawn and opened until it is sent", async () => {
    const { outgoing } = await setup();
    const page = picked("page.html", "<script>", "text/html");
    await outgoing.add("c1", [picked("../../one.png"), page]);
    const [one, two] = outgoing.chosen("c1");
    const blocks = withFiles([], [one!, two!]) as { props: { url: string } }[];
    const [first, second] = blocks.map(({ props }) => outgoing.here(props.url));
    expect(first).toMatchObject({ picture: true, viewable: true, size: { width: 4, height: 3 } });
    expect(first!.uri).toMatch(/\/outgoing\/[0-9a-f-]{36}\/Genos%20photo\.png$/);
    expect(second).toMatchObject({ picture: false, viewable: false });
    await outgoing.remove("c1", one!.id);
    expect(outgoing.chosen("c1")).toEqual([two]);
    expect(outgoing.here(blocks[0]!.props.url)).toBeNull();
    // An address from somebody else that looks like one of these.
    expect(outgoing.here("outgoing:../../genos.db")).toBeNull();
});

test("at sign-out nothing goes on, and nothing stays", async () => {
    const { outgoing, write, net, log, stop } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.hold = true;
    await write();
    await stop();
    deleteOutgoingFiles();
    await settle();
    expect(log).toEqual(["upload one.png"]);
    expect(outgoingFiles(null).ids()).toEqual([]);
});

test("one that never gets through does not stop the files of other chats", async () => {
    const { outgoing, write, net, log, sent, next } = await setup();
    await outgoing.add("c1", [picked("huge.png")]);
    await outgoing.add("c2", [picked("small.png")]);
    net.failing = "huge.png";
    await write("Huge");
    await write("Small", "c2");
    await next(0);
    expect(sent.map(({ body_text: text }) => text)).toEqual(["Small"]);
    expect(log).toEqual(["upload huge.png", "upload small.png", "send Small"]);
});

test("writing on does not send a failing file again and again; a new connection does", async () => {
    const { outgoing, write, net, log, sync, next, sent } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.answers = [[502, ""]];
    await write("Picture");
    await write("Text", "c2");
    await write("More", "c2");
    const uploads = () => log.filter((line) => line === "upload one.png").length;
    expect(uploads()).toBe(1);
    void sync.onConnected();
    await next(0);
    expect(uploads()).toBe(2);
    expect(sent.map(({ body_text: text }) => text)).toEqual(["Text", "More", "Picture"]);
});

test("a message that failed while its file was sent stays failed", async () => {
    const { outgoing, write, net, held, store, next, sent } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    net.hold = true;
    await write("Picture");
    // The person was removed from the chat.
    await store.forget("c1");
    held[0]!();
    await next(0);
    expect(await store.unsent()).toMatchObject([{ failed: true }]);
    expect(sent).toEqual([]);
});

test("the limit is asked again before a file is refused", async () => {
    const { outgoing, net } = await setup();
    net.limit = 1;
    await outgoing.add("c1", [picked("small.png")]);
    net.limit = 25;
    const large = picked("large.bin", Buffer.alloc(1024 * 1024 + 1), "application/octet-stream");
    expect(await outgoing.add("c1", [large])).toMatchObject({ tooLarge: [], limit: 25 });
});

test("one that was opened stays for the other app when its message is sent", async () => {
    const { outgoing, write, net, held, next } = await setup();
    await outgoing.add("c1", [picked("one.zip", "PK", "application/zip")]);
    const [file] = outgoing.chosen("c1");
    net.hold = true;
    await write();
    const lent = outgoing.lend(`outgoing:${file!.id}`);
    held[0]!();
    await next(0);
    expect(new File(lent!.uri).exists).toBe(true);
});

const GIF = "https://media3.giphy.com/media/abc/giphy.gif#size=480x270";
const linkOf = () => ({
    name: "Yes GIF",
    url: GIF,
    preview: "https://media3.giphy.com/media/abc/200w.gif",
    width: 480,
    height: 270,
});

test("a GIF goes as the web's picture block, with nothing uploaded, also after a restart", async () => {
    const first = await setup();
    await first.outgoing.link("c1", linkOf());
    const again = await setup(first.db);
    expect(again.outgoing.chosen("c1")).toHaveLength(1);
    await again.write("Yes!");
    expect(again.log).toEqual(["send Yes!"]);
    expect(again.sent[0]!.body).toEqual([
        { type: "image", props: { url: GIF, name: "Yes GIF" }, children: [] },
    ]);
});

test("a GIF that waits is shown from its address, also between files that are still here", async () => {
    const { outgoing } = await setup();
    await outgoing.add("c1", [picked("one.png")]);
    await outgoing.link("c1", linkOf());
    const [file, gif] = outgoing.chosen("c1");
    expect(withFilesHere([], [file!, gif!])).toEqual([
        { type: "image", props: { url: `outgoing:${file!.id}`, name: "one.png" }, children: [] },
        { type: "image", props: { url: GIF, name: "Yes GIF" }, children: [] },
    ]);
    await outgoing.remove("c1", gif!.id);
    expect(outgoing.chosen("c1")).toEqual([file]);
});

test("a GIF counts towards the ten of one message", async () => {
    const { outgoing } = await setup();
    for (let n = 0; n < 10; n += 1) expect(await outgoing.link("c1", linkOf())).toBe(true);
    expect(await outgoing.link("c1", linkOf())).toBe(false);
    expect(outgoing.chosen("c1")).toHaveLength(10);
});
