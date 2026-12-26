/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { type Chat, createChats, isUnread } from "@shared/chats";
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
    const server = {
        answer,
        down: false,
        calls: 0,
        before: async () => {},
        /** The ids of the pinned and of the muted chats. */
        pins: [] as string[],
        muted: [] as string[],
        marksDown: false,
        beforePins: async () => {},
        /** What was sent to the unread mark's address, in order. */
        sent: [] as string[],
        refuses: false,
    };
    const send = async (method: string, path: string) => {
        if (server.down) throw new ApiError("offline");
        if (server.refuses) throw new ApiError("rejected", 404);
        server.sent.push(`${method} ${path}`);
    };
    const subscribed: string[] = [];
    let clock = 1_000;
    const make = () => {
        const list = createChats({
            store,
            api: {
                get: async (path: string) => {
                    const mark = path === "/api/v3/pins/" || path.includes("notification");
                    if (mark && (server.down || server.marksDown)) throw new ApiError("offline");
                    if (path === "/api/v3/pins/") {
                        const pins = server.pins.map((channelId) => ({
                            id: channelId,
                            channelId,
                        }));
                        await server.beforePins();
                        return { pins };
                    }
                    if (path === "/api/v2/user/notification-preferences/") {
                        return {
                            muted_chats: server.muted.map((id) => ({ chat_type: 2, chat_id: id })),
                        };
                    }
                    server.calls += 1;
                    const channels = server.answer;
                    await server.before();
                    if (server.down) throw new ApiError("offline");
                    return { channels };
                },
                post: (path: string) => send("POST", path),
                delete: (path: string) => send("DELETE", path),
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

// A direct chat is in every team both its people are on, and its notices name the team it was
// started in.
test.each([
    ["channel.created", { id: "dm", kind: 1, teamId: "t2" }],
    ["channel.appeared", { channelId: "dm", kind: 1, teamId: "t2" }],
])("%s of a direct chat from another team is asked about at once", async (name, event) => {
    const { chats, server, ids, wait, subscribed } = await setup();
    await chats.onConnected();
    server.answer = [chat("c1"), chat("dm", { kind: 1 })];
    chats.onEvent(name, event);
    await wait();
    expect(ids().sort()).toEqual(["c1", "dm"]);
    expect(subscribed).toEqual(["dm"]);
});

test("a direct chat this team does not list is asked about once", async () => {
    const { chats, server, ids, wait } = await setup();
    await chats.onConnected();
    chats.onEvent("channel.created", { id: "dm", kind: 1, teamId: "t2" });
    await wait();
    expect(ids()).toEqual(["c1"]);
    chats.onEvent("message.created", message(1, { id: "x1", channelId: "dm" }));
    await wait(10_000);
    expect(server.calls).toBe(2);
});

test("a new group chat of another team is not asked about", async () => {
    const { chats, server, wait, subscribed } = await setup();
    await chats.onConnected();
    chats.onEvent("channel.created", { id: "g", kind: 2, teamId: "t2" });
    await wait(10_000);
    expect(server.calls).toBe(1);
    expect(subscribed).toEqual([]);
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

const three = () => [
    chat("old", { latestMessage: message(1, { channelId: "old" }) }),
    chat("mid", { latestMessage: message(3, { channelId: "mid" }) }),
    chat("new", { latestMessage: message(5, { channelId: "new" }) }),
];
const pins = (list: ReturnType<typeof createChats>) => [...list.get().pinned].sort();

test("pinned chats come first, each group newest first", async () => {
    const { chats, server, ids } = await setup(three());
    server.pins = ["old", "mid"];
    await chats.onConnected();
    expect(ids()).toEqual(["mid", "old", "new"]);
    expect(pins(chats)).toEqual(["mid", "old"]);
});

test("a pin made or removed elsewhere moves the chat at once", async () => {
    const { chats, ids } = await setup(three());
    await chats.onConnected();
    chats.onEvent("pin.added", { pin: { id: "p", channelId: "old" } });
    expect(ids()).toEqual(["old", "new", "mid"]);
    chats.onEvent("pin.removed", { channelId: "old" });
    expect(ids()).toEqual(["new", "mid", "old"]);
    // Nothing that names no chat changes anything.
    chats.onEvent("pin.added", { pin: null });
    chats.onEvent("pin.removed", {});
    expect(pins(chats)).toEqual([]);
});

test("a pin made while the pins are on their way is not lost", async () => {
    const { chats, server } = await setup(three());
    let release = () => {};
    server.beforePins = () => new Promise<void>((resolve) => (release = resolve));
    server.pins = ["mid"];
    const connected = chats.onConnected();
    await settle();
    chats.onEvent("pin.added", { pin: { channelId: "old" } });
    chats.onEvent("pin.removed", { channelId: "mid" });
    release();
    await connected;
    expect(pins(chats)).toEqual(["old"]);
});

test("muted chats are known by their id", async () => {
    const { chats, server } = await setup(three());
    server.muted = ["mid"];
    await chats.onConnected();
    expect([...chats.get().muted]).toEqual(["mid"]);
    server.muted = [];
    await chats.refresh();
    expect([...chats.get().muted]).toEqual([]);
});

test("pins and mutes are on the device for the next start, also without a network", async () => {
    const { chats, server, make } = await setup(three());
    server.pins = ["old"];
    server.muted = ["mid"];
    await chats.onConnected();
    await settle();
    server.down = true;
    const next = make();
    await next.open();
    expect(next.get().chats.map((c) => c.id)).toEqual(["old", "new", "mid"]);
    expect([...next.get().muted]).toEqual(["mid"]);
});

test("pins and mutes that cannot be read stay as they were, and the list still arrives", async () => {
    const { chats, server, ids } = await setup(three());
    server.pins = ["old"];
    server.muted = ["mid"];
    await chats.onConnected();
    server.marksDown = true;
    server.answer = [...three(), chat("more", { latestMessage: null })];
    await chats.refresh();
    expect(ids()).toContain("more");
    expect(pins(chats)).toEqual(["old"]);
    expect([...chats.get().muted]).toEqual(["mid"]);
});

test("a chat this person just started is in the list when that is done", async () => {
    const { chats, server, row, subscribed } = await setup();
    await chats.onConnected();
    server.answer = [chat("c1"), chat("started", { latestMessage: null })];
    expect(await chats.started("started")).toBe("listed");
    expect(row("started")).toBeDefined();
    expect(subscribed).toContain("started");
});

test("starting says when the chat is not one of this team, or the list could not be read", async () => {
    const { chats, server, wait } = await setup();
    await chats.onConnected();
    await wait();
    expect(await chats.started("other-team")).toBe("elsewhere");
    await wait();
    server.down = true;
    expect(await chats.started("new")).toBe("unread");
});

test("pins and mutes that could not be read are asked for again by themselves", async () => {
    const { chats, server, wait, ids } = await setup(three());
    server.pins = ["old"];
    server.marksDown = true;
    await chats.onConnected();
    await wait(5_000);
    expect(pins(chats)).toEqual([]);
    server.marksDown = false;
    await wait(10_000);
    expect(ids()).toEqual(["old", "new", "mid"]);
});

describe("what the person does with a chat", () => {
    /** The server's list of mutes, with a part this app does not know. */
    const other = { chat_type: 4, chat_id: "x", chat_name: "Ada, Ben", since: 7 };
    async function act(over: { down?: boolean; answer?: unknown; ack?: unknown } = {}) {
        const sent: unknown[] = [];
        const saved: unknown[] = [];
        const { store } = await setup();
        const chats = createChats({
            store,
            api: {
                get: async () => {
                    if (over.down) throw new ApiError("offline");
                    return "answer" in over ? over.answer : { muted_chats: [other] };
                },
                put: async (_path: string, body: unknown) => void saved.push(body),
            } as unknown as Api,
            send: async (name, payload) => {
                sent.push([name, payload]);
                return "ack" in over ? over.ack : { ok: true };
            },
            userId: "me",
            teamId: "t",
        });
        await chats.open();
        return { chats, sent, saved };
    }
    const one = { id: "c1", kind: 2 };

    test("a pin shows at once and goes to the other devices", async () => {
        const { chats, sent } = await act();
        const done = chats.pin("c1", true);
        await settle();
        expect(chats.get().pinned.has("c1")).toBe(true);
        expect(await done).toBe("done");
        await chats.pin("c1", false);
        expect(chats.get().pinned.has("c1")).toBe(false);
        expect(sent).toEqual([
            ["pin.add", { channel_id: "c1" }],
            ["pin.remove", { channel_id: "c1" }],
        ]);
    });

    test("a pin the server does not take is taken back", async () => {
        const without = await act({ ack: null });
        expect(await without.chats.pin("c1", true)).toBe("offline");
        const refused = await act({ ack: { ok: false } });
        expect(await refused.chats.pin("c1", true)).toBe("refused");
        for (const { chats } of [without, refused]) expect(chats.get().pinned.size).toBe(0);
    });

    test("a mute leaves the others as they are", async () => {
        const { chats, saved } = await act();
        expect(await chats.mute(one, "Kiosk launch", true)).toBe("done");
        expect(chats.get().muted.has("c1")).toBe(true);
        expect(await chats.mute(one, "Kiosk launch", false)).toBe("done");
        expect(chats.get().muted.has("c1")).toBe(false);
        const mine = { chat_type: 2, chat_id: "c1", chat_name: "Kiosk launch" };
        expect(saved).toEqual([{ muted_chats: [other, mine] }, { muted_chats: [other] }]);
    });

    test("a list of mutes from before the mute does not undo it", async () => {
        const { store } = await setup();
        const held: (() => void)[] = [];
        const hold = () => new Promise<void>((resolve) => held.push(resolve));
        let asked = 0;
        const chats = createChats({
            store,
            api: {
                get: async (path: string) => {
                    if (!path.includes("notification")) return { pins: [], channels: [] };
                    asked += 1;
                    // The second one is the app's own, on its way while the mute is saved.
                    if (asked === 2) await hold();
                    return { muted_chats: [] };
                },
                put: hold,
            } as unknown as Api,
            userId: "me",
            teamId: "t",
        });
        await chats.open();
        const done = chats.mute(one, "Kiosk launch", true);
        await settle();
        const connected = chats.onConnected();
        await settle();
        const [saved, answered] = held;
        saved!();
        expect(await done).toBe("done");
        answered!();
        await connected;
        expect(asked).toBe(2);
        expect(chats.get().muted.has("c1")).toBe(true);
    });

    test("without a connection, or with a list nobody can read, nothing is written", async () => {
        const offline = await act({ down: true });
        expect(await offline.chats.mute(one, "", true)).toBe("offline");
        const odd = await act({ answer: {} });
        expect(await odd.chats.mute(one, "", true)).toBe("refused");
        for (const { chats, saved } of [offline, odd]) {
            expect(saved).toEqual([]);
            expect(chats.get().muted.size).toBe(0);
        }
    });
});

const UNREAD = "/api/v3/channels/c1/unread/";

test("a chat marked unread by hand reads as unread, also after one's own message", async () => {
    const mine = { sender: { userId: "me", userName: "Me" } };
    const { chats, row } = await setup([
        chat("c1", { markedUnread: true, unreadCount: 2, latestMessage: message(1, mine) }),
        chat("empty", { markedUnread: true, latestMessage: null }),
        chat("read", { markedUnread: false }),
    ]);
    await chats.onConnected();
    expect(row()?.unreadCount).toBe(0);
    expect(
        chats
            .get()
            .chats.filter(isUnread)
            .map((c) => c.id)
    ).toEqual(["c1"]);
});

test("marked and unmarked: shown at once, sent in order, kept on the device", async () => {
    const { chats, row, server, make } = await setup([chat("c1", { markedUnread: false })]);
    await chats.onConnected();
    const marked = chats.unread("c1", true);
    await Promise.resolve();
    expect(row()?.markedUnread).toBe(true);
    const unmarked = chats.unread("c1", false);
    await expect(marked).resolves.toBe("done");
    await expect(unmarked).resolves.toBe("done");
    expect(row()?.markedUnread).toBe(false);
    expect(server.sent).toEqual([`POST ${UNREAD}`, `DELETE ${UNREAD}`]);
    await chats.unread("c1", true);
    const next = make();
    await next.open();
    expect(next.get().chats[0]?.markedUnread).toBe(true);
});

test("a mark the server did not take is taken back, with the reason", async () => {
    const { chats, row, server } = await setup([chat("c1", { markedUnread: false })]);
    await chats.onConnected();
    server.down = true;
    await expect(chats.unread("c1", true)).resolves.toBe("offline");
    expect(row()?.markedUnread).toBe(false);
    server.down = false;
    server.refuses = true;
    await expect(chats.unread("c1", true)).resolves.toBe("refused");
    expect(row()?.markedUnread).toBe(false);
});

test("opening a chat takes its mark off; a mark made while it is open stays", async () => {
    const { chats, row, server, wait } = await setup([chat("c1", { markedUnread: true })]);
    await chats.onConnected();
    const leave = chats.opened("c1");
    await settle();
    expect(row()?.markedUnread).toBe(false);
    expect(server.sent).toEqual([`DELETE ${UNREAD}`]);
    // Marked on another device while it is open here.
    server.answer = [chat("c1", { markedUnread: true })];
    chats.onEvent("channel.appeared", { teamId: "t", channelId: "c1", kind: 2 });
    await wait();
    expect(row()?.markedUnread).toBe(true);
    expect(server.sent).toHaveLength(1);
    leave();
});

test("opened before the list is in: the mark it brings goes, unless the chat was left", async () => {
    const answer = [chat("c1", { markedUnread: true }), chat("c2", { markedUnread: true })];
    const { chats, row, server } = await setup(answer);
    chats.opened("c1");
    chats.opened("c2")();
    expect(server.sent).toEqual([]);
    await chats.onConnected();
    await settle();
    expect(server.sent).toEqual([`DELETE ${UNREAD}`]);
    expect(row()?.markedUnread).toBe(false);
    expect(row("c2")?.markedUnread).toBe(true);
});
