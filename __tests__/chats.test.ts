/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { type Chat, createChats } from "@shared/chats";
import type { Message } from "@shared/messages";

import { nodeDatabase } from "./helpers/node-database";

const at = (minute: number) => `2026-01-01T10:${String(minute).padStart(2, "0")}:00.000000+00:00`;

const message = (seq: number, over: Partial<Message> = {}): Message => ({
    id: `m${seq}`,
    channelId: "c1",
    seq,
    isThreadReply: false,
    sender: { userId: "ben", userName: "Ben" },
    tsSent: at(seq),
    tsUpdated: at(seq),
    deletedAt: null,
    mentions: [],
    ...over,
});

const chat = (id: string, over: Partial<Chat> = {}): Chat => ({
    id,
    kind: 2,
    title: id,
    unreadCount: 0,
    latestMessage: message(1, { channelId: id }),
    tsCreated: at(0),
    ...over,
});

const lists: ReturnType<typeof createChats>[] = [];
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => jest.useFakeTimers({ doNotFake: ["setImmediate"] }));
afterEach(() => {
    lists.splice(0).forEach((list) => list.stop());
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
});

async function setup(answer: Chat[] = [chat("c1")]) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const server = { answer, down: false, calls: 0, before: async () => {} };
    const subscribed: string[] = [];
    let clock = 1_000;
    const make = () => {
        const list = createChats({
            store,
            api: {
                get: async () => {
                    server.calls += 1;
                    const channels = server.answer;
                    await server.before();
                    if (server.down) throw new ApiError("offline");
                    return { channels };
                },
            } as unknown as Api,
            userId: "me",
            teamId: "t",
            subscribe: (id) => subscribed.push(id),
            now: () => (clock += 1),
        });
        lists.push(list);
        return list;
    };
    const chats = make();
    await chats.open();
    const row = (id = "c1") => chats.get().chats.find((c) => c.id === id);
    const ids = () => chats.get().chats.map((c) => c.id);
    /** The next automatic refresh, and everything after it. */
    const wait = async (ms = 1_000) => {
        await jest.advanceTimersByTimeAsync(ms);
        await settle();
    };
    return { store, server, chats, make, row, ids, wait, subscribed };
}

test("nothing to show yet, then the server's list, newest first", async () => {
    const { chats, ids, server } = await setup([
        chat("old"),
        chat("new", { latestMessage: message(5, { channelId: "new" }) }),
        chat("empty", { latestMessage: null, tsCreated: at(3) }),
    ]);
    expect(chats.get().status).toBe("loading");
    await chats.onConnected();
    expect(chats.get().status).toBe("ready");
    expect(ids()).toEqual(["new", "empty", "old"]);
    expect(server.calls).toBe(1);
});

test("the next start shows the device's copy without a network", async () => {
    const { chats, make, server } = await setup();
    await chats.onConnected();
    const asOf = chats.get().asOf;
    server.down = true;
    const next = make();
    await next.open();
    expect(next.get()).toMatchObject({ status: "ready", asOf, chats: [{ id: "c1" }] });
    next.onOffline();
    await next.refresh();
    expect(next.get()).toMatchObject({ status: "ready", offline: true, asOf });
});

test("with no copy and no answer it says so, tries by itself, and recovers", async () => {
    const { chats, server, wait, ids } = await setup();
    server.down = true;
    await chats.refresh();
    expect(chats.get().status).toBe("failed");
    server.down = false;
    await wait(5_000);
    expect(chats.get().status).toBe("ready");
    expect(ids()).toEqual(["c1"]);
});

test("another try after a failure is shown as loading", async () => {
    const { chats, server } = await setup();
    server.down = true;
    await chats.refresh();
    const trying = chats.retry();
    expect(chats.get().status).toBe("loading");
    await trying;
    expect(chats.get().status).toBe("failed");
});

test("a new message moves its chat to the top and counts once", async () => {
    const { chats, ids, row, store } = await setup([
        chat("c1"),
        chat("c2", { latestMessage: message(2, { channelId: "c2" }) }),
    ]);
    await chats.onConnected();
    const other = row("c2");
    chats.onEvent("message.created", message(3));
    chats.onEvent("message.created", message(3));
    expect(ids()).toEqual(["c1", "c2"]);
    expect(row()).toMatchObject({ unreadCount: 1, latestMessage: { id: "m3" } });
    // The other row is the same object, so its part of the screen is not drawn again.
    expect(row("c2")).toBe(other);
    await settle();
    expect((await store.chats()).find((c) => c.id === "c1")).toMatchObject({ unreadCount: 1 });
});

test("messages out of order are all counted, and the newest one is shown", async () => {
    const { chats, row } = await setup();
    await chats.onConnected();
    chats.onEvent("message.created", message(4));
    chats.onEvent("message.created", message(3));
    expect(row()).toMatchObject({ unreadCount: 2, latestMessage: { id: "m4" } });
});

test("a message that arrives while the list is fetched is neither lost nor counted twice", async () => {
    const { chats, server, row } = await setup();
    await chats.onConnected();
    // The server already has m2 in its answer, and m3 not yet.
    server.answer = [chat("c1", { unreadCount: 1, latestMessage: message(2) })];
    server.before = async () => {
        await settle();
        chats.onEvent("message.created", message(2));
        chats.onEvent("message.created", message(3));
    };
    await chats.refresh();
    expect(row()).toMatchObject({ unreadCount: 2, latestMessage: { id: "m3" } });
});

test("a reply counts only when it was also sent to the chat", async () => {
    const { chats, row } = await setup();
    await chats.onConnected();
    chats.onEvent("message.created", message(2, { isThreadReply: true }));
    expect(row()).toMatchObject({ unreadCount: 0, latestMessage: { id: "m1" } });
    chats.onEvent("message.created", message(3, { isThreadReply: true, alsoInChannel: true }));
    expect(row()).toMatchObject({ unreadCount: 1, latestMessage: { id: "m3" } });
});

test("one's own message, written anywhere, leaves nothing unread", async () => {
    const mine = { sender: { userId: "me", userName: "Me" } };
    const { chats, row } = await setup([
        chat("c1", { unreadCount: 4 }),
        chat("c2", { unreadCount: 1, latestMessage: message(1, { channelId: "c2", ...mine }) }),
    ]);
    await chats.onConnected();
    expect(row("c2")?.unreadCount).toBe(0);
    chats.onEvent("message.created", message(2, mine));
    expect(row()?.unreadCount).toBe(0);
});

test("a mention stays marked until the chat is read", async () => {
    const { chats, row, server } = await setup();
    await chats.onConnected();
    const mentions = [{ mentionedUserId: "me" }];
    chats.onEvent("message.created", message(2, { mentions }));
    chats.onEvent("message.created", message(3));
    expect(row()).toMatchObject({ unreadCount: 2, mentionedAt: 2 });
    // The server's row does not say it, only its last message does.
    server.answer = [chat("c1", { unreadCount: 2, latestMessage: message(3) })];
    await chats.refresh();
    expect(row()?.mentionedAt).toBe(2);
    chats.onEvent("read.advanced", { channelId: "c1", lastReadMessageId: "m3" });
    expect(row()).toMatchObject({ unreadCount: 0, mentionedAt: null });
});

test("the mention was read, other messages were not: no longer marked", async () => {
    const { chats, row, store, server } = await setup();
    await chats.onConnected();
    const mention = message(2, { mentions: [{ mentionedUserId: "me" }] });
    for (const next of [message(1), mention, message(3)]) {
        await store.save(next);
        chats.onEvent("message.created", next);
    }
    await chats.read("c1", "m2");
    expect(row()).toMatchObject({ unreadCount: 1, mentionedAt: null });

    // The same while away: two of five are unread, and the mention is not among them.
    chats.onEvent("message.created", message(4, { mentions: [{ mentionedUserId: "me" }] }));
    expect(row()?.mentionedAt).toBe(4);
    server.answer = [chat("c1", { unreadCount: 2, latestMessage: message(7) })];
    await chats.refresh();
    expect(row()?.mentionedAt).toBeNull();
});

test("the list says which chats have an unread message that names you", async () => {
    const { chats, row, server } = await setup([
        chat("c1", { unreadCount: 3, latestMessage: message(5), unreadMentionSeq: 3 }),
    ]);
    await chats.onConnected();
    expect(row()?.mentionedAt).toBe(3);
    // It is no longer unread, or its words no longer name you.
    server.answer = [
        chat("c1", { unreadCount: 3, latestMessage: message(5), unreadMentionSeq: null }),
    ];
    await chats.refresh();
    expect(row()?.mentionedAt).toBeNull();
    // One's own last message leaves nothing unread, whatever the row says.
    server.answer = [
        chat("c1", {
            unreadCount: 1,
            latestMessage: message(6, { sender: { userId: "me" } }),
            unreadMentionSeq: 6,
        }),
    ];
    await chats.refresh();
    expect(row()).toMatchObject({ unreadCount: 0, mentionedAt: null });
});

test("the read position of a row follows what is read and written here", async () => {
    const { chats, row, store } = await setup([chat("c1", { lastReadSeq: 1 })]);
    await chats.onConnected();
    for (const seq of [2, 3]) {
        await store.save(message(seq));
        chats.onEvent("message.created", message(seq));
    }
    await chats.read("c1", "m2");
    expect(row()).toMatchObject({ unreadCount: 1, lastReadSeq: 2 });
    // An older position, sent late, does not move it back.
    await store.save(message(1));
    await chats.read("c1", "m1");
    expect(row()?.lastReadSeq).toBe(2);
    chats.onEvent("message.created", message(4, { sender: { userId: "me" } }));
    expect(row()).toMatchObject({ unreadCount: 0, lastReadSeq: 4 });
});

test("a server that does not give the read position gets none made up", async () => {
    const { chats, row } = await setup();
    await chats.onConnected();
    chats.onEvent("message.created", message(2, { sender: { userId: "me" } }));
    await chats.read("c1", "m2");
    expect(row()).not.toHaveProperty("lastReadSeq");
});

test("people joining or leaving a group or channel fetch its number of members", async () => {
    const { chats, server, wait } = await setup([
        chat("c1", { kind: 3, memberCount: 2 }),
        chat("dm", { kind: 1, memberCount: null }),
    ]);
    await chats.onConnected();
    const other = { userId: "clara" };
    chats.onEvent("channel.member_added", { channelId: "c1", member: other });
    await wait();
    expect(server.calls).toBe(2);
    chats.onEvent("channel.member_removed", { channelId: "c1", userId: "clara" });
    await wait();
    expect(server.calls).toBe(3);
    chats.onEvent("channel.member_added", { channelId: "dm", member: other });
    await wait();
    expect(server.calls).toBe(3);
});

test("a gap on this device is never counted as read", async () => {
    const { chats, row, store, server, wait } = await setup();
    await store.save(message(5));
    server.answer = [chat("c1", { unreadCount: 5, latestMessage: message(10) })];
    await chats.onConnected();
    chats.onEvent("read.advanced", { channelId: "c1", lastReadMessageId: "m5" });
    await wait();
    expect(row()?.unreadCount).toBe(5);
    expect(server.calls).toBe(2);
});

test("read half way on another device: the rest stays unread", async () => {
    const { chats, row, store } = await setup();
    await chats.onConnected();
    await store.save(message(1));
    for (const seq of [2, 3, 4, 5]) {
        const next = message(seq, seq === 4 ? { sender: { userId: "me" } } : {});
        await store.save(next);
        if (seq !== 4) chats.onEvent("message.created", next);
    }
    expect(row()?.unreadCount).toBe(3);
    await chats.read("c1", "m2");
    expect(row()?.unreadCount).toBe(2);
    // An older position, sent late, changes nothing.
    await chats.read("c1", "m2");
    chats.onEvent("read.advanced", {
        channelId: "c1",
        threadRootId: "m1",
        lastReadMessageId: "m5",
    });
    expect(row()?.unreadCount).toBe(2);
});

test("read up to a message this device does not have: the server is asked", async () => {
    const { chats, server, row, wait } = await setup([chat("c1", { unreadCount: 9 })]);
    await chats.onConnected();
    server.answer = [chat("c1", { unreadCount: 3 })];
    chats.onEvent("read.advanced", { channelId: "c1", lastReadMessageId: "unknown" });
    await wait();
    expect(row()?.unreadCount).toBe(3);
});

test("a deleted last message leaves the list at once, then the one before it is shown", async () => {
    const { chats, server, row, wait } = await setup([
        chat("c1", { latestMessage: message(2, { bodyText: "secret" }) }),
    ]);
    await chats.onConnected();
    server.answer = [chat("c1")];
    chats.onEvent("message.deleted", { id: "m2", channelId: "c1" });
    expect(row()?.latestMessage).toMatchObject({ bodyText: "", body: [] });
    await wait();
    expect(row()?.latestMessage?.id).toBe("m1");
});

test("an edited last message shows its new text", async () => {
    const { chats, row } = await setup();
    await chats.onConnected();
    chats.onEvent("message.updated", message(1, { bodyText: "better" }));
    expect(row()?.latestMessage?.bodyText).toBe("better");
});

test("a chat that appears is fetched, and its live events are asked for", async () => {
    const { chats, server, ids, wait, subscribed } = await setup();
    await chats.onConnected();
    server.answer = [chat("c1"), chat("c2")];
    chats.onEvent("channel.created", { id: "c2", kind: 2 });
    chats.onEvent("channel.appeared", { channelId: "c2" });
    await wait();
    expect(ids().sort()).toEqual(["c1", "c2"]);
    expect(subscribed).toEqual(["c2", "c2"]);
    // Two events, one question.
    expect(server.calls).toBe(2);
});

test("a chat one is no longer in leaves the list and the device", async () => {
    const { chats, ids, store } = await setup([chat("c1"), chat("c2"), chat("c3"), chat("c4")]);
    await chats.onConnected();
    chats.onEvent("channel.member_removed", { channelId: "c1", userId: "me" });
    chats.onEvent("channel.member_removed", { channelId: "c2", userId: "ben" });
    chats.onEvent("membership.removed", { channels: [{ id: "c3" }] });
    expect(ids()).toEqual(["c2", "c4"]);
    await settle();
    expect((await store.chats()).map((c) => c.id).sort()).toEqual(["c2", "c4"]);
});

test("what ends while the list is fetched does not come back with an older answer", async () => {
    const { chats, server, ids, row, store } = await setup([chat("c1"), chat("c2"), chat("c3")]);
    await chats.onConnected();
    const seen: unknown[] = [];
    chats.subscribe(() => seen.push([ids(), row("c2")?.latestMessage?.bodyText]));
    server.answer = [
        chat("c1"),
        chat("c2", { latestMessage: message(2, { channelId: "c2", bodyText: "secret" }) }),
    ];
    server.before = async () => {
        await settle();
        server.before = async () => {};
        server.answer = [chat("c2")];
        chats.onEvent("channel.member_removed", { channelId: "c1", userId: "me" });
        chats.onEvent("message.deleted", { id: "m2", channelId: "c2" });
    };
    await chats.refresh();
    expect(server.calls).toBe(3);
    expect(JSON.stringify(seen)).not.toMatch(/c1|secret/);
    await settle();
    expect((await store.chats()).map((c) => c.id)).toEqual(["c2"]);
});

test("a busy chat of another team does not fetch the list again and again", async () => {
    const { chats, server, wait, ids, subscribed } = await setup();
    await chats.onConnected();
    const there = (seq: number) => message(seq, { id: `x${seq}`, channelId: "other" });
    chats.onEvent("message.created", there(1));
    await wait();
    expect(server.calls).toBe(2);
    for (const seq of [2, 3, 4]) chats.onEvent("message.created", there(seq));
    chats.onEvent("channel.appeared", { teamId: "t2", channelId: "other2" });
    await wait(10_000);
    expect(server.calls).toBe(2);
    expect(subscribed).toEqual([]);
    // Joined later, in this team.
    server.answer = [chat("c1"), chat("other")];
    chats.onEvent("channel.appeared", { teamId: "t", channelId: "other" });
    await wait();
    expect(ids()).toContain("other");
});

test("a chat missing from the server's list leaves the device", async () => {
    const { chats, server, store, ids } = await setup([chat("c1"), chat("c2")]);
    await chats.onConnected();
    server.answer = [chat("c2")];
    await chats.refresh();
    expect(ids()).toEqual(["c2"]);
    expect((await store.chats()).map((c) => c.id)).toEqual(["c2"]);
});

test("an answer that changes nothing draws nothing again", async () => {
    const { chats, server, row } = await setup();
    await chats.onConnected();
    const before = row();
    server.answer = [chat("c1")];
    await chats.refresh();
    expect(row()).toBe(before);
});

test("a renamed chat keeps its count and last message", async () => {
    const { chats, row, server } = await setup([chat("c1", { unreadCount: 2 })]);
    await chats.onConnected();
    server.down = true;
    chats.onEvent("channel.updated", {
        id: "c1",
        title: "New name",
        unreadCount: 0,
        latestMessage: null,
    });
    expect(row()).toMatchObject({
        title: "New name",
        unreadCount: 2,
        latestMessage: { id: "m1" },
    });
});

test("the copy is right up to the moment the connection ends", async () => {
    const { chats } = await setup();
    await chats.onConnected();
    const before = chats.get().asOf!;
    chats.onDropped();
    chats.onOffline();
    expect(chats.get().offline).toBe(true);
    expect(chats.get().asOf).toBeGreaterThan(before);
    await chats.onConnected();
    expect(chats.get().offline).toBe(false);
});

test("an old copy is not called current because a connection came and went", async () => {
    const { chats, make, server, wait } = await setup();
    await chats.onConnected();
    chats.stop();
    const asOf = chats.get().asOf;
    server.down = true;
    const next = make();
    await next.open();
    await next.onConnected();
    next.onDropped();
    next.onOffline();
    expect(next.get()).toMatchObject({ status: "ready", offline: true, asOf });
    await wait(0);
});

test("a strange answer is a failure, and strange rows are left out", async () => {
    const { chats, server, ids } = await setup();
    server.answer = null as unknown as Chat[];
    await chats.refresh();
    expect(chats.get().status).toBe("failed");
    server.answer = [chat("c1"), { id: 5 }, null] as unknown as Chat[];
    await chats.refresh();
    expect(ids()).toEqual(["c1"]);
});
