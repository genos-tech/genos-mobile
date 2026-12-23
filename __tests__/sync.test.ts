/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import type { Delta, Message } from "@shared/messages";
import { createSync } from "@shared/sync";

import { nodeDatabase } from "./helpers/node-database";

const message = (id: string, over: Partial<Message> = {}): Message => ({
    id,
    channelId: "c1",
    isThreadReply: false,
    tsSent: `2026-01-01T00:00:0${id.slice(-1)}+00:00`,
    tsUpdated: "2026-01-01T00:00:10+00:00",
    deletedAt: null,
    bodyText: id,
    ...over,
});

const delta = (messages: Message[], over: Partial<Delta> = {}): Delta => ({
    server_time: "2026-01-01T00:01:00+00:00",
    data: { messages },
    ...over,
});

async function setup() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const answers: { main: Delta; threads: Delta } = { main: delta([]), threads: delta([]) };
    const asked: (string | undefined)[] = [];
    const log: string[] = [];
    const api: Api = {
        get: async <T>(path: string, query?: Record<string, string | undefined>) => {
            log.push(`get ${path}`);
            asked.push(query?.since);
            return (path.endsWith("/threads/") ? answers.threads : answers.main) as T;
        },
        post: async <T>() => ({}) as T,
    };
    /** A server that keeps one message for one correlation id. */
    const server = new Map<string, Message>();
    const link = { up: true, loseAnswer: false, refuse: "" };
    const send = async (_: string, payload: unknown) => {
        const { correlation_id: id, body_text: text } = payload as Record<string, string>;
        log.push(`send ${text}`);
        if (!link.up) return null;
        if (link.refuse) return { ok: false, code: link.refuse };
        if (!server.has(id!)) server.set(id!, message(`m${server.size + 1}`, { bodyText: text }));
        return link.loseAnswer ? null : { ok: true, data: server.get(id!) };
    };
    let ids = 0;
    const sync = createSync({
        store,
        api,
        send,
        userId: "me",
        newId: () => `id-${++ids}`,
        now: () => ids,
    });
    const write = (text: string) =>
        sync.write({ channelId: "c1", parentId: null, body: [], bodyText: text });
    const shown = async () => (await store.messages("c1")).map((m) => m.bodyText);
    return { db, store, sync, api, answers, asked, log, server, link, write, shown };
}

test("running the migrations again changes nothing", async () => {
    const { db } = await setup();
    await migrate(db);
});

test("the first fetch asks for everything, the next one from a little before the last", async () => {
    const { sync, answers, asked, shown } = await setup();
    answers.main = delta([message("m1")]);
    await sync.catchUp("c1");
    await sync.catchUp("c1");
    expect(asked).toEqual([
        undefined,
        undefined,
        "2026-01-01T00:00:55.000Z",
        "2026-01-01T00:00:55.000Z",
    ]);
    expect(await shown()).toEqual(["m1"]);
});

test("the same message from every side is there once, and an older copy changes nothing", async () => {
    const { sync, answers, shown } = await setup();
    await sync.onEvent("message.created", message("m1", { bodyText: "first" }));
    await sync.onEvent(
        "message.updated",
        message("m1", { bodyText: "edited", tsUpdated: "2026-01-01T00:00:30+00:00" })
    );
    answers.main = delta([message("m1", { bodyText: "first" })]);
    await sync.catchUp("c1");
    expect(await shown()).toEqual(["edited"]);
});

test("a full reload replaces only the timeline it is about", async () => {
    const { sync, answers, shown } = await setup();
    answers.main = delta([message("m1")]);
    answers.threads = delta([message("m2", { isThreadReply: true })]);
    await sync.catchUp("c1");
    answers.main = delta([message("m3")], { force_full_reload: true });
    answers.threads = delta([]);
    await sync.catchUp("c1");
    expect(await shown()).toEqual(["m2", "m3"]);
});

test("moved messages, new reactions and history past the plan's limit are applied", async () => {
    const { sync, store, answers, shown } = await setup();
    answers.main = delta([
        message("m1", { tsSent: "2025-01-01T00:00:00+00:00" }),
        message("m2"),
        message("m3"),
    ]);
    await sync.catchUp("c1");
    answers.main = delta([], {
        retention: { cutoff: "2025-06-01T00:00:00+00:00" },
        data: { deletes: ["m2"], reactions_changed: [{ message_id: "m3", reactions: ["+1"] }] },
    });
    await sync.catchUp("c1");
    expect(await shown()).toEqual(["m3"]);
    expect((await store.messages("c1"))[0]?.reactions).toEqual(["+1"]);
});

test("a chat the person can no longer see leaves the device", async () => {
    const { sync, api, answers, shown } = await setup();
    answers.main = delta([message("m1")]);
    await sync.catchUp("c1");
    api.get = async () => {
        throw new ApiError("forbidden", 403);
    };
    await sync.catchUp("c1");
    expect(await shown()).toEqual([]);
});

test("removed from a chat: forgotten; someone else removed: kept", async () => {
    const { sync, shown } = await setup();
    await sync.onEvent("message.created", message("m1"));
    await sync.onEvent("channel.member_removed", { channelId: "c1", userId: "other" });
    expect(await shown()).toEqual(["m1"]);
    await sync.onEvent("channel.member_removed", { channelId: "c1", userId: "me" });
    expect(await shown()).toEqual([]);
});

test("what is written offline is kept, and sent once, in order, when back", async () => {
    const { sync, store, link, server, write, shown } = await setup();
    link.up = false;
    await write("one");
    await write("two");
    expect((await store.unsent()).map((u) => u.bodyText)).toEqual(["one", "two"]);
    link.up = true;
    await sync.onConnected();
    expect([...server.values()].map((m) => m.bodyText)).toEqual(["one", "two"]);
    expect(await store.unsent()).toEqual([]);
    expect(await shown()).toEqual(["one", "two"]);
});

test("a lost answer does not make a second message", async () => {
    const { sync, store, link, server, write, shown } = await setup();
    link.loseAnswer = true;
    await write("one");
    expect(await store.unsent()).toHaveLength(1);
    link.loseAnswer = false;
    await sync.flush();
    expect(server.size).toBe(1);
    expect(await shown()).toEqual(["one"]);
    expect(await store.unsent()).toEqual([]);
});

test("the live copy of a sent message removes the waiting one", async () => {
    const { sync, store, link, write } = await setup();
    link.loseAnswer = true;
    await write("one");
    await sync.onEvent("message.created", { ...message("m1"), correlation_id: "id-1" });
    expect(await store.unsent()).toEqual([]);
    expect((await store.messages("c1"))[0]).not.toHaveProperty("correlation_id");
});

test("waiting messages go out before anything is fetched", async () => {
    const { sync, link, answers, log, write } = await setup();
    await sync.catchUp("c1");
    link.up = false;
    await write("one");
    link.up = true;
    answers.main = delta([]);
    log.length = 0;
    await sync.onConnected();
    expect(log[0]).toBe("send one");
});

test("a refused message keeps its text and does not hold up the next", async () => {
    const { store, link, server, write } = await setup();
    link.refuse = "VALIDATION_FAILED";
    await write("bad");
    link.refuse = "";
    await write("good");
    expect((await store.unsent()).map((u) => [u.bodyText, u.failed])).toEqual([["bad", true]]);
    expect([...server.values()].map((m) => m.bodyText)).toEqual(["good"]);
});

test("typed text is kept until it is cleared", async () => {
    const { store } = await setup();
    await store.setDraft("c1", "half a sentence");
    expect(await store.draft("c1")).toBe("half a sentence");
    await store.setDraft("c1", "");
    expect(await store.draft("c1")).toBe("");
});

test.each([
    ["409: This chat is archived.", true],
    ["403: Not a member.", true],
    ["401: Token expired.", false],
    ["429: Slow down.", false],
    ["500: Server error.", false],
    ["Network error contacting Django: timeout", false],
])("a send answered %s is final: %s", async (message, final) => {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const sent: string[] = [];
    let ids = 0;
    const sync = createSync({
        store,
        api: { get: async <T>() => delta([]) as T, post: async <T>() => ({}) as T },
        send: async (_, payload) => {
            sent.push((payload as { body_text: string }).body_text);
            return { ok: false, code: "BACKEND_ERROR", message };
        },
        userId: "me",
        newId: () => `id-${++ids}`,
    });
    await sync.write({ channelId: "c1", parentId: null, body: [], bodyText: "one" });
    await sync.write({ channelId: "c2", parentId: null, body: [], bodyText: "two" });
    // A final refusal lets the next one go; otherwise the queue waits, in order.
    expect(sent.includes("two")).toBe(final);
    expect((await store.unsent()).map((u) => u.failed)).toEqual([final, final]);
});

test("a chat known only from a live message is fetched after being away", async () => {
    const { sync, log } = await setup();
    await sync.onEvent("message.created", message("m1"));
    await sync.onConnected();
    expect(log).toContain("get /api/v3/channels/c1/messages/");
});

test("removal from a team or project takes its chats off the device", async () => {
    const { sync, shown } = await setup();
    await sync.onEvent("message.created", message("m1"));
    await sync.onEvent("membership.removed", { channels: [{ kind: 3, id: "c1" }] });
    expect(await shown()).toEqual([]);
});

test("messages deleted for good leave the device; a new reply count is applied", async () => {
    const { sync, store, shown } = await setup();
    await sync.onEvent("message.created", message("m1"));
    await sync.onEvent("message.created", message("m2"));
    await sync.onEvent("message.reply_count_changed", {
        id: "m2",
        channelId: "c1",
        replyCount: 3,
    });
    await sync.onEvent("messages.deleted", { channelId: "c1", messageIds: ["m1"] });
    expect(await shown()).toEqual(["m2"]);
    expect((await store.messages("c1"))[0]?.replyCount).toBe(3);
});
