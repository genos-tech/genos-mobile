/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import type { Message } from "@shared/messages";
import { createReads } from "@shared/reads";
import { createRoom, type RoomOptions } from "@shared/room";
import { createSync } from "@shared/sync";

import { nodeDatabase } from "./helpers/node-database";

const START = Date.UTC(2026, 0, 1);
const message = (n: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START + n * 60_000).toISOString();
    return {
        id: `m${String(n).padStart(5, "0")}`,
        channelId: "c1",
        seq: n,
        isThreadReply: false,
        sender: { userId: "ben" },
        body: [],
        bodyText: `text ${n}`,
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => message(from + i));

/** A server with the web's rules: the newest 500 first, then pages before a message. */
function fakeServer(history: Message[], cap = 500) {
    const server = {
        history,
        replies: [] as Message[],
        down: false,
        olderDown: false,
        older: 0,
        /** Whether it can give the messages around one. */
        arounds: true,
        /** How often it was asked for them. */
        around: [] as Record<string, string | undefined>[],
        /** Runs after the answer was made and before it arrives. */
        onTheWay: async () => {},
        reload: false,
        /** When the server says an answer is from: up to here the copy has everything. */
        time: message(9e4).tsSent,
        /** What is new cannot be fetched. */
        newDown: false,
    };
    const api = {
        get: async (path: string, query: Record<string, string | undefined> = {}) => {
            if (server.down) throw new ApiError("offline");
            const answer = (() => {
                const main = server.history.filter((m) => !m.isThreadReply || m.alsoInChannel);
                if (path.endsWith("/older/")) {
                    if (server.olderDown) throw new ApiError("server", 500);
                    server.older += 1;
                    const at = main.findIndex((m) => m.id === query.before);
                    const before = main.slice(0, at);
                    return { messages: before.slice(-cap), hasMore: before.length > cap };
                }
                if (path.endsWith("/around/")) {
                    // As Django answers an address it does not know: not the API's own words.
                    if (!server.arounds) throw new ApiError("not-found", 404);
                    if (server.olderDown) throw new ApiError("server", 500);
                    server.around.push(query);
                    const shown = main.filter((m) => !m.deletedAt);
                    const at = shown.findIndex((m) => m.id === query.message_id);
                    if (at < 0) throw new ApiError("not-found", 404, true);
                    const from = Math.max(0, at - Number(query.before));
                    const to = at + 1 + Number(query.after);
                    return {
                        messageId: query.message_id,
                        messages: shown.slice(from, to),
                        hasOlder: from > 0,
                        hasNewer: to < shown.length,
                    };
                }
                if (path.startsWith("/api/v3/messages/")) {
                    if (server.olderDown) throw new ApiError("server", 500);
                    const one = server.history.find((m) => path.endsWith(`/${m.id}/`));
                    if (!one) throw new ApiError("not-found", 404, true);
                    return one;
                }
                if (server.newDown) throw new ApiError("server", 500);
                if (path.endsWith("/threads/")) {
                    const replies = server.history.filter((m) => m.isThreadReply);
                    return { server_time: server.time, data: { messages: replies } };
                }
                const full = !query.since || server.reload;
                const rows = full ? main : main.filter((m) => m.tsUpdated > query.since!);
                return {
                    server_time: server.time,
                    ...((rows.length > cap || server.reload) && { force_full_reload: true }),
                    data: { messages: rows.slice(-cap) },
                };
            })();
            await server.onTheWay();
            return answer;
        },
    } as unknown as Api;
    return { server, api };
}

const open: { close(): void }[] = [];
afterEach(() => open.splice(0).forEach((one) => one.close()));

async function setup(history: Message[], over: Partial<RoomOptions> = {}, cap?: number) {
    const store = createStore(await migrated());
    const { server, api } = fakeServer(history, cap);
    const link = { up: true };
    let ids = 0;
    const sync = createSync({
        store,
        api,
        send: async (_, payload) => {
            const p = payload as Record<string, string>;
            if (!link.up) return null;
            const sent = message(8_000 + Number(p.correlation_id!.slice(1)), {
                bodyText: p.body_text,
                isThreadReply: !!p.parent_id,
                sender: { userId: "me" },
            });
            return { ok: true, data: sent };
        },
        userId: "me",
        newId: () => `u${++ids}`,
        now: () => ids,
    });
    open.push({ close: () => sync.stop() });
    const errors: unknown[] = [];
    const make = (more: Partial<RoomOptions> = {}) => {
        const room = createRoom({
            channelId: "c1",
            store,
            api,
            catchUp: sync.catchUp,
            userId: "me",
            unread: null,
            onError: (error) => errors.push(error),
            ...over,
            ...more,
        });
        open.push(room);
        return room;
    };
    const room = make();
    const texts = () => room.get().messages.map((m) => m.bodyText);
    const numbers = (of = room) => of.get().messages.map((m) => m.seq);
    return { store, server, link, sync, room, make, texts, numbers, errors };
}

async function migrated() {
    const db = nodeDatabase();
    await migrate(db);
    return db;
}

/** Down to the first message, as when scrolling up. */
async function toTheStart(room: ReturnType<typeof createRoom>) {
    for (let i = 0; i < 1_000 && room.get().older !== "end"; i += 1) await room.loadOlder();
}
const down = (from: number, to: number) =>
    range(to, from)
        .map((m) => m.seq)
        .reverse();
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("the newest page first, then every older message once, in order", async () => {
    const { room, numbers, server } = await setup(range(1, 1_234));
    expect(room.get().status).toBe("loading");
    await room.open();
    expect(room.get().status).toBe("ready");
    expect(numbers()).toEqual(down(1_234, 1_195));
    await toTheStart(room);
    expect(numbers()).toEqual(down(1_234, 1));
    expect(server.older).toBe(2);
});

test("what was read once is there without a connection", async () => {
    const { room, make, numbers, server } = await setup(range(1, 120), {}, 50);
    await room.open();
    await toTheStart(room);
    server.down = true;
    const again = make();
    await again.open();
    expect(again.get().status).toBe("ready");
    await toTheStart(again);
    expect(numbers(again)).toEqual(down(120, 1));
});

test("an old reply that was also sent to the chat does not hide what is before the page", async () => {
    const history = range(1, 200);
    history[4] = message(5, { isThreadReply: true, alsoInChannel: true });
    const { room, numbers } = await setup(history, {}, 50);
    await room.open();
    await toTheStart(room);
    expect(numbers()).toEqual(down(200, 1));
});

test("a copy that is replaced while an older page is on its way gets no gap", async () => {
    const history = range(1, 300);
    history[99] = message(100, { isThreadReply: true, alsoInChannel: true });
    const { room, numbers, server, sync } = await setup(history, {}, 50);
    await room.open();
    await toTheStart(room);
    server.history = range(1, 600).map((m) => history[(m.seq! as number) - 1] ?? m);
    server.reload = true;
    await sync.catchUp("c1");
    server.reload = false;
    server.onTheWay = async () => {
        server.onTheWay = async () => {};
        server.reload = true;
        await sync.catchUp("c1");
        server.reload = false;
    };
    await toTheStart(room);
    expect(numbers()).toEqual(down(600, 1));
});

test("live messages: at the end, once, and an edit changes only its own row", async () => {
    const { room, store, numbers, texts } = await setup(range(1, 5));
    await room.open();
    const before = room.get().messages;
    await store.save(message(7));
    await store.save(message(6));
    await store.save(message(6));
    await settle();
    expect(numbers()).toEqual([7, 6, 5, 4, 3, 2, 1]);
    const edited = message(3, { bodyText: "edited", tsUpdated: message(9).tsSent });
    await store.save(edited);
    await settle();
    expect(texts()[4]).toBe("edited");
    expect(room.get().messages[3]).toBe(before[1]);
    await store.save(message(2, { deletedAt: message(9).tsSent, tsUpdated: message(9).tsSent }));
    await store.remove(["m00001"]);
    await store.save(message(8, { isThreadReply: true }));
    await store.save(message(8, { id: "other", channelId: "c2" }));
    await settle();
    expect(numbers()).toEqual([7, 6, 5, 4, 3]);
});

test("a repeated fetch with nothing new draws nothing", async () => {
    const { room, sync } = await setup(range(1, 5));
    await room.open();
    const { messages } = room.get();
    await sync.catchUp("c1");
    await settle();
    expect(room.get().messages).toBe(messages);
});

test("a message written here is one row, from waiting to sent", async () => {
    const { room, sync, link, texts } = await setup(range(1, 3));
    await room.open();
    link.up = false;
    await sync.write({ channelId: "c1", parentId: null, body: [], bodyText: "mine" });
    await sync.write({ channelId: "c1", parentId: "m00001", body: [], bodyText: "a reply" });
    await settle();
    expect(room.get().unsent.map((u) => u.bodyText)).toEqual(["mine"]);
    const rows: number[] = [];
    room.subscribe(() => {
        const { messages, unsent } = room.get();
        rows.push([...messages, ...unsent].filter((m) => m.bodyText === "mine").length);
    });
    link.up = true;
    await sync.flush();
    await settle();
    expect(texts()[0]).toBe("mine");
    expect(new Set(rows)).toEqual(new Set([1]));
    expect(room.keyOf(room.get().messages[0]!)).toBe("u1");
});

test("a failed message can be sent again or removed", async () => {
    const { room, sync, store, link, texts } = await setup(range(1, 1));
    await room.open();
    link.up = false;
    for (const text of ["first", "second"]) {
        await sync.write({ channelId: "c1", parentId: null, body: [], bodyText: text });
    }
    await store.failUnsent("u1");
    await store.failUnsent("u2");
    await settle();
    expect(room.get().unsent.map((u) => u.failed)).toEqual([true, true]);
    await store.removeUnsent("u2");
    link.up = true;
    await sync.retry("u1");
    await settle();
    expect(room.get().unsent).toEqual([]);
    expect(texts()).toEqual(["first", "text 1"]);
});

test("where the unread messages start, also when that is on an older page", async () => {
    const history = range(1, 100);
    const { room, store } = await setup(history, {
        unread: { count: 60, upTo: message(100) },
    });
    await room.open();
    expect(room.get().newFrom).toBeNull();
    await room.loadOlder();
    expect(room.get().newFrom).toBe("m00041");
    await store.save(message(101));
    await settle();
    expect(room.get().newFrom).toBe("m00041");
});

const mine = { sender: { userId: "me" } };
test.each([
    ["what came after the count", { count: 2, upTo: message(5) }, {}, "m00004"],
    ["nothing was unread, and something came", { count: 0, upTo: message(9) }, {}, "m00010"],
    ["nothing is new", { count: 0, upTo: message(10) }, {}, null],
    // The server counts own messages too.
    ["after the last own message", { count: 6, upTo: message(10) }, { 7: mine }, "m00008"],
    ["the last one is my own", { count: 2, upTo: message(8) }, { 10: mine }, null],
    ["more than the chat has", { count: 40, upTo: message(10) }, {}, "m00001"],
    ["the list does not have the chat", null, {}, null],
    // The list's read position says it, whatever a count would reach back to.
    ["after the read position", { count: 9, upTo: message(10), readSeq: 6 }, {}, "m00007"],
    ["a chat never read", { count: 10, upTo: message(10), readSeq: null }, {}, "m00001"],
    ["read to the end", { count: 1, upTo: message(10), readSeq: 10 }, {}, null],
    ["own message after that", { count: 4, upTo: message(10), readSeq: 5 }, { 7: mine }, "m00008"],
    ["read, and something came", { count: 0, upTo: message(9), readSeq: 9 }, {}, "m00010"],
])("the first new message: %s", async (_, unread, changed, first) => {
    const history = range(1, 10).map((m) => ({
        ...m,
        ...(changed as Record<number, object>)[m.seq as number],
    }));
    const { room, store } = await setup(history, { unread });
    await room.open();
    await room.loadOlder();
    expect(room.get().newFrom).toBe(first);
    // What comes while the chat is open is not marked.
    await store.save(message(11));
    await settle();
    expect(room.get().newFrom).toBe(first);
});

test("with the read position, the line is found however many are unread", async () => {
    const { room } = await setup(range(1, 150), {
        unread: { count: 100, upTo: message(150), readSeq: 30 },
    });
    await room.open();
    expect(room.get().newFrom).toBeNull();
    await toTheStart(room);
    expect(room.get().newFrom).toBe("m00031");
});

test("the first new message is looked for only when nothing is missing", async () => {
    const { room, server, make } = await setup(range(1, 5));
    await room.open();
    server.history = range(1, 8);
    server.down = true;
    const again = make({ unread: { count: 3, upTo: message(8) } });
    await again.open();
    expect(again.get()).toMatchObject({ status: "ready", newFrom: null });
    server.down = false;
    server.reload = true;
    await again.onConnected();
    expect(again.get().newFrom).toBe("m00006");
});

test("a reply also sent to the chat stays when the threads are fetched anew", async () => {
    const both = { isThreadReply: true, alsoInChannel: true };
    const { room, store, numbers } = await setup([message(1), message(2, both), message(3)]);
    await room.open();
    const reply = message(4, { isThreadReply: true });
    await store.save(reply);
    const data = { messages: [message(5, { isThreadReply: true })] };
    await store.applyDelta("c1", "threads", { server_time: "x", force_full_reload: true, data });
    await settle();
    expect(numbers()).toEqual([3, 2, 1]);
    expect((await store.messages("c1")).map((m) => m.seq)).toEqual([1, 2, 3, 5]);
});

test("a chat never opened before and no connection: it says so, and recovers", async () => {
    const { room, server, numbers } = await setup(range(1, 3));
    server.down = true;
    await room.open();
    expect(room.get().status).toBe("failed");
    server.down = false;
    const trying = room.retry();
    expect(room.get().status).toBe("loading");
    await trying;
    expect(room.get().status).toBe("ready");
    expect(numbers()).toEqual([3, 2, 1]);
});

test("an older page that fails can be asked for again", async () => {
    const { room, server, numbers } = await setup(range(1, 100), {}, 40);
    await room.open();
    server.olderDown = true;
    await room.loadOlder();
    expect(room.get().older).toBe("failed");
    server.olderDown = false;
    await toTheStart(room);
    expect(numbers()).toEqual(down(100, 1));
});

test("a chat that is gone takes its messages off the screen", async () => {
    const { room, store } = await setup(range(1, 3));
    await room.open();
    await store.forget("c1");
    await settle();
    expect(room.get()).toMatchObject({ status: "gone", messages: [] });
});

test("an empty chat is ready and at its start", async () => {
    const { room } = await setup([]);
    await room.open();
    await room.loadOlder();
    expect(room.get()).toMatchObject({ status: "ready", messages: [], older: "end" });
});

test("a long chat: a new message costs the same as in a short one", async () => {
    const { room, store } = await setup(range(1, 5_000));
    await room.open();
    await toTheStart(room);
    expect(room.get().messages).toHaveLength(5_000);
    const before = new Set(room.get().messages);
    const read = jest.spyOn(JSON, "parse");
    await store.save(message(5_001));
    await settle();
    expect(read.mock.calls.length).toBeLessThan(5);
    read.mockRestore();
    expect(room.get().messages.filter((m) => !before.has(m))).toHaveLength(1);
});

describe("how far the person has read", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    function setup() {
        const marks = new Map<string, string>();
        const store = {
            mark: async (key: string) => marks.get(key) ?? null,
            setMark: async (key: string, value: string) => void marks.set(key, value),
            unreadAfter: async () => link.after,
        };
        const sent: string[] = [];
        const link: {
            answer: { ok: boolean; code?: string } | null;
            after: { place: number; unread: number } | null;
        } = { answer: { ok: true }, after: null };
        const make = () =>
            createReads({
                store,
                userId: "me",
                send: async (_, payload) => {
                    sent.push((payload as Record<string, string>).last_read_message_id!);
                    return link.answer;
                },
            });
        return { reads: make(), make, sent, link };
    }

    test("the furthest message is sent once, and never an older one", async () => {
        const { reads, sent } = setup();
        expect(reads.seen(message(1))).toBe(true);
        expect(reads.seen(message(3))).toBe(true);
        expect(reads.seen(message(2))).toBe(false);
        await jest.advanceTimersByTimeAsync(10_000);
        expect(sent).toEqual(["m00003"]);
        reads.stop();
    });

    test("one's own message, sent after leaving the chat, is read too", async () => {
        const { reads, sent, link } = setup();
        reads.seen(message(3));
        await reads.flush();
        link.after = { place: 3, unread: 0 };
        await reads.wrote(message(4));
        await reads.flush();
        expect(sent).toEqual(["m00003", "m00004"]);
        reads.stop();
    });

    test("also after a restart, without opening the chat again", async () => {
        const { reads, make, sent, link } = setup();
        reads.seen(message(3));
        await reads.flush();
        reads.stop();
        const next = make();
        await next.open();
        link.after = { place: 3, unread: 0 };
        await next.wrote(message(4));
        await next.flush();
        expect(sent).toEqual(["m00003", "m00004"]);
        next.stop();
    });

    test("not when others wrote before it", async () => {
        const { reads, sent, link } = setup();
        reads.seen(message(3));
        await reads.flush();
        link.after = { place: 3, unread: 1 };
        await reads.wrote(message(6));
        link.after = { place: 3, unread: 0 };
        await reads.caughtUp("c1");
        await reads.wrote(message(7, { isThreadReply: true }));
        await reads.flush();
        expect(sent).toEqual(["m00003"]);
        reads.stop();
    });

    test("when others may have written before it, it waits until the chat is complete here", async () => {
        const { reads, sent, link } = setup();
        reads.seen(message(3));
        await reads.wrote(message(6));
        await reads.flush();
        expect(sent).toEqual(["m00003"]);
        link.after = { place: 3, unread: 0 };
        await reads.caughtUp("c1");
        await reads.flush();
        expect(sent).toEqual(["m00003", "m00006"]);
        reads.stop();
    });

    test("read without a connection: sent after a restart", async () => {
        const { reads, make, sent, link } = setup();
        link.answer = null;
        reads.seen(message(4));
        await reads.flush();
        reads.stop();
        link.answer = { ok: true };
        const next = make();
        await next.open();
        await next.flush();
        await next.flush();
        expect(sent).toEqual(["m00004", "m00004"]);
        next.stop();
    });

    test("an answer that says no is asked a few times, not for ever", async () => {
        const { reads, sent, link } = setup();
        link.answer = { ok: false, code: "NOT_FOUND" };
        reads.seen(message(4));
        for (let i = 0; i < 6; i += 1) await reads.flush();
        expect(sent).toHaveLength(3);
        // A server in trouble is not a no.
        link.answer = { ok: false, code: "BACKEND_ERROR" };
        reads.seen(message(5));
        for (let i = 0; i < 6; i += 1) await reads.flush();
        link.answer = { ok: true };
        await reads.flush();
        await reads.flush();
        expect(sent.filter((id) => id === "m00005")).toHaveLength(7);
        reads.stop();
    });
});

describe("opened at a message", () => {
    const at = (n: number) => ({ at: message(n).id });

    test("one the device has: it is there at once, with what is around it", async () => {
        const { room, make, numbers, server } = await setup(range(1, 300));
        await room.open();
        server.down = true;
        const old = make(at(150));
        await old.open();
        expect(old.get()).toMatchObject({ target: "here", newer: "more", status: "ready" });
        expect(numbers(old)).toEqual(down(160, 110));
        await old.loadNewer();
        expect(numbers(old)).toEqual(down(200, 110));
        await old.loadOlder();
        expect(numbers(old)[0]).toBe(200);
        expect(numbers(old).at(-1)).toBe(70);
        while (old.get().newer !== "end") await old.loadNewer();
        expect(numbers(old)).toEqual(down(300, 70));
    });

    test("one of the last: the end of the chat is on the screen too", async () => {
        const { room, make, numbers } = await setup(range(1, 100));
        await room.open();
        const last = make(at(97));
        await last.open();
        expect(last.get()).toMatchObject({ target: "here", newer: "end" });
        expect(numbers(last)[0]).toBe(100);
    });

    test("a server without the messages around one: pages are fetched until it is there", async () => {
        const { make, numbers, server } = await setup(range(1, 1_234), at(150), 300);
        server.arounds = false;
        const room = make();
        const states: unknown[] = [];
        room.subscribe(() => states.push(room.get().target));
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", newer: "more", newFrom: null });
        expect(server.older).toBe(3);
        expect(numbers(room)).toEqual(down(160, 110));
        expect(states[0]).toBe("looking");
    });

    test("such a server, too far back: it stops, and goes on when asked", async () => {
        const { make, server } = await setup(range(1, 700), at(5), 50);
        server.arounds = false;
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "far", messages: [] });
        expect(server.older).toBe(10);
        await room.retry();
        expect(room.get().target).toBe("here");
    });

    test.each([
        ["not there for this person", {}],
        ["deleted", { deletedAt: "2026-01-02" }],
        ["in a thread", { isThreadReply: true, threadRootId: "m00001" }],
    ])("%s: the chat opens as always", async (_, over) => {
        const gone = Object.keys(over).length ? [message(5, over)] : [];
        const { make, numbers } = await setup([...gone, ...range(10, 100)], at(5));
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "missing", newer: "end", status: "ready" });
        expect(numbers(room)[0]).toBe(100);
    });

    test("no answer: it says so, and a connection or another try finds it", async () => {
        const { make, server } = await setup(range(1, 900), at(100), 300);
        server.olderDown = true;
        const room = make();
        await room.open();
        expect(room.get().target).toBe("failed");
        server.olderDown = false;
        await room.onConnected();
        expect(room.get().target).toBe("here");
    });

    test("the first time without a connection: later it is found all the same", async () => {
        const { make, server } = await setup(range(1, 900), at(100), 300);
        server.down = true;
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "failed", status: "failed" });
        server.down = false;
        await room.retry();
        expect(room.get()).toMatchObject({ target: "here", status: "ready" });
    });

    test("a new message does not appear in the middle, and is there at the end", async () => {
        const { room, make, numbers, store } = await setup(range(1, 200));
        await room.open();
        const old = make(at(100));
        await old.open();
        await store.save(message(201));
        await store.save(message(100, { bodyText: "changed", tsUpdated: message(9e5).tsSent }));
        await settle();
        expect(numbers(old)[0]).toBe(110);
        expect(old.get().messages.find((m) => m.seq === 100)?.bodyText).toBe("changed");
        while (old.get().newer !== "end") await old.loadNewer();
        expect(numbers(old)[0]).toBe(201);
        await store.save(message(202));
        await settle();
        expect(numbers(old)[0]).toBe(202);
    });

    test("the copy is replaced meanwhile: it goes back to the message", async () => {
        const { room, make, numbers, server, sync } = await setup(range(1, 600), {}, 200);
        await toTheStart2(room);
        const old = make(at(100));
        await old.open();
        server.reload = true;
        await sync.catchUp("c1");
        server.reload = false;
        for (let i = 0; i < 50 && old.get().target !== "here"; i += 1) await settle();
        expect(old.get().target).toBe("here");
        expect(numbers(old)).toContain(100);
    });

    test("the copy is replaced while someone reads further up: they stay there", async () => {
        const { room, make, numbers, server, sync } = await setup(range(1, 400));
        await room.open();
        const old = make(at(200));
        await old.open();
        await old.loadOlder();
        await old.loadNewer();
        const before = numbers(old);
        const row = old.get().messages[5];
        server.reload = true;
        await sync.catchUp("c1");
        await settle();
        expect(numbers(old)).toEqual(before);
        expect(old.get().messages[5]).toBe(row);
    });

    test("newer messages after a list that was read again: none is left out", async () => {
        const { room, make, numbers, server, store, sync } = await setup(range(1, 400));
        await room.open();
        const old = make(at(200));
        await old.open();
        await old.loadNewer();
        server.reload = true;
        // Asked for in the moment between the news and reading the list again.
        store.onChange((change) => void (change.kind === "chat" && old.loadNewer()));
        await sync.catchUp("c1");
        await settle();
        while (old.get().newer !== "end") await old.loadNewer();
        expect(numbers(old)).toEqual(down(400, Number(numbers(old).at(-1))));
    });

    test("newer messages that cannot be read are asked for again", async () => {
        const { room, make, numbers, store } = await setup(range(1, 200));
        await room.open();
        const old = make(at(100));
        await old.open();
        jest.spyOn(store, "newer").mockRejectedValueOnce(new Error("busy"));
        await old.loadNewer();
        expect(old.get().newer).toBe("more");
        await old.loadNewer();
        expect(numbers(old)[0]).toBe(150);
    });

    async function toTheStart2(room: ReturnType<typeof createRoom>) {
        await room.open();
        await toTheStart(room);
    }
});

describe("opened at a message the device does not have", () => {
    /** 900 messages, of which the device has the newest 300. */
    const far = (n: number) => setup(range(1, 900), { at: message(n).id }, 300);

    test("one request brings it with those around it, apart from the chat's copy", async () => {
        const { store, make, server, numbers } = await far(100);
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", older: "more", newer: "more" });
        expect(numbers(room)).toEqual(down(140, 60));
        expect(server.around).toEqual([{ message_id: "m00100", before: "40", after: "40" }]);
        expect(server.older).toBe(0);
        // The copy has no gap: it starts where it did, and the others are only kept by their ids.
        expect((await store.oldest("c1")).id).toBe("m00601");
        expect((await store.page("c1", null, 1_000)).at(-1)!.seq).toBe(601);
        expect(await store.byIds(["m00100"])).toHaveLength(1);
    });

    test("scrolling either way asks for more, and where they meet the copy they join it", async () => {
        const { store, make, server, numbers } = await far(500);
        const room = make();
        await room.open();
        expect(numbers(room)).toEqual(down(540, 460));
        await room.loadOlder();
        expect(server.around.at(-1)).toEqual({
            message_id: "m00460",
            before: "100",
            after: "0",
        });
        expect(numbers(room)).toEqual(down(540, 360));
        await room.loadNewer();
        expect(numbers(room)).toEqual(down(580, 360));
        expect(room.get().newer).toBe("more");
        await room.loadNewer();
        // 580 to 620 reaches the copy, which begins at 601: now there is nothing to keep apart.
        expect((await store.oldest("c1")).id).toBe("m00360");
        while (room.get().newer !== "end") await room.loadNewer();
        expect(numbers(room)).toEqual(down(900, 360));
        const asked = server.around.length;
        await toTheStart(room);
        expect(numbers(room)).toEqual(down(900, 1));
        // From the copy on, older ones come in the pages of the older route.
        expect(server.around).toHaveLength(asked);
        expect(server.older).toBeGreaterThan(0);
    });

    test("one that reaches the copy at once is part of it", async () => {
        const { store, make, numbers } = await far(590);
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "here" });
        expect((await store.oldest("c1")).id).toBe("m00550");
        expect(numbers(room)).toEqual(down(630, 550));
    });

    test("the first of the chat: nothing older", async () => {
        const { make, numbers } = await far(3);
        const room = make();
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", older: "end", newer: "more" });
        expect(numbers(room).at(-1)).toBe(1);
    });

    test("it is asked for while what is new is fetched, when the chat has a copy", async () => {
        const { make, room, server } = await far(100);
        await room.close();
        const first = make({ at: undefined });
        await first.open();
        const events: string[] = [];
        server.onTheWay = async () => {
            events.push("left");
            await settle();
            events.push("came");
        };
        const old = make();
        await old.open();
        expect(old.get().target).toBe("here");
        // What is new, and the messages around: both left before either came back.
        expect(events.slice(0, 3)).toEqual(["left", "left", "came"]);
    });

    test("without a connection, the message the device has is shown, and filled in later", async () => {
        const { store, make, server, numbers } = await far(100);
        await make({ at: undefined }).open();
        // Such as one that was flagged, or found by an earlier look.
        await store.saveAll([message(100)]);
        const room = make();
        server.olderDown = true;
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", older: "failed", newer: "more" });
        expect(numbers(room)).toEqual([100]);
        await room.loadNewer();
        await room.onConnected();
        expect(numbers(room)).toEqual([100]);
        server.olderDown = false;
        await room.onConnected();
        expect(room.get()).toMatchObject({ target: "here", older: "more", newer: "more" });
        expect(numbers(room)).toEqual(down(140, 60));
    });

    test("deleted since it was asked for: it leaves the screen, the others stay", async () => {
        const { store, make, numbers } = await far(100);
        const room = make();
        await room.open();
        await store.save(
            message(99, { deletedAt: "2026-01-02", tsUpdated: message(9_000).tsSent })
        );
        await settle();
        expect(numbers(room)).not.toContain(99);
        expect(numbers(room)).toContain(100);
    });

    test("a change to one of them shows", async () => {
        const { store, make } = await far(100);
        const room = make();
        await room.open();
        const before = room.get().messages.find((m) => m.seq === 120)!;
        await store.patch("m00100", { bodyText: "changed" });
        await settle();
        const now = room.get().messages;
        expect(now.find((m) => m.seq === 100)!.bodyText).toBe("changed");
        expect(now.find((m) => m.seq === 120)).toBe(before);
    });

    test("a copy replaced meanwhile: they are asked for again", async () => {
        const { make, server, numbers, sync } = await far(100);
        const room = make();
        await room.open();
        server.reload = true;
        await sync.catchUp("c1");
        for (let i = 0; i < 50 && room.get().target !== "here"; i += 1) await settle();
        await settle();
        expect(room.get().target).toBe("here");
        expect(numbers(room)).toEqual(down(140, 60));
        expect(server.around).toHaveLength(2);
    });

    test("the copy is replaced during the look: it is looked at again, not reported missing", async () => {
        const { store, make, server, sync, numbers } = await far(100);
        await make({ at: undefined }).open();
        const save = store.saveAll.bind(store);
        // Between what was brought being kept and being read.
        jest.spyOn(store, "saveAll").mockImplementationOnce(async (messages) => {
            await save(messages);
            server.reload = true;
            await sync.catchUp("c1");
            server.reload = false;
        });
        const old = make();
        const targets: unknown[] = [];
        old.subscribe(() => targets.push(old.get().target));
        await old.open();
        await settle();
        expect(targets).not.toContain("missing");
        expect(old.get().target).toBe("here");
        expect(numbers(old)).toEqual(down(140, 60));
        expect(server.around).toHaveLength(2);
    });

    /** The copy is from when the chat had 300 messages; it has 900 now. */
    async function behind() {
        const chat = await setup(range(1, 300));
        chat.server.time = message(300).tsSent;
        await chat.room.open();
        chat.room.close();
        chat.server.history = range(1, 900);
        chat.server.time = message(900).tsSent;
        return chat;
    }

    test("newer than the copy and not reaching it, with no news: the gap is not passed over", async () => {
        const { make, server, numbers } = await behind();
        server.newDown = true;
        const room = make({ at: message(800).id });
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", older: "more", newer: "more" });
        expect(numbers(room)).toEqual(down(840, 760));
        // Scrolling up fetches what is between, and what is shown never skips any.
        for (let i = 0; i < 9 && Number(numbers(room).at(-1)) > 200; i += 1) {
            await room.loadOlder();
            expect(numbers(room)).toEqual(down(840, Number(numbers(room).at(-1))));
        }
        while (room.get().newer !== "end") await room.loadNewer();
        expect(numbers(room)).toEqual(down(900, Number(numbers(room).at(-1))));
    });

    /**
     * The copy has everything up to 100, the chat could not catch up since the connection came
     * back, and one message arrives live.
     */
    async function behindAndLive() {
        const chat = await setup(range(1, 100));
        chat.server.time = message(100).tsSent;
        await chat.room.open();
        chat.room.close();
        chat.server.history = range(1, 105);
        chat.server.time = message(105).tsSent;
        chat.server.down = true;
        await chat.sync.onConnected();
        return chat;
    }

    test("a live message is not put after a gap while the chat cannot catch up", async () => {
        const { make, sync, server, numbers } = await behindAndLive();
        await sync.onEvent("message.created", message(105));
        await sync.onEvent("message.created", message(106));
        await settle();
        const room = make();
        await room.open();
        expect(numbers(room)).toEqual(down(100, 61));
        // Once it can, everything is there.
        server.history = range(1, 106);
        server.time = message(106).tsSent;
        server.down = false;
        await room.onConnected();
        await settle();
        expect(numbers(room)).toEqual(down(106, Number(numbers(room).at(-1))));
    });

    test("nor in a chat that is open, and two that arrive together are both held", async () => {
        const { make, sync, numbers } = await behindAndLive();
        const room = make();
        await room.open();
        await Promise.all([
            sync.onEvent("message.created", message(104)),
            sync.onEvent("message.created", message(105)),
        ]);
        await settle();
        expect(numbers(room)).toEqual(down(100, 61));
    });

    test("a chat that was not caught up yet is asked for when a message arrives", async () => {
        const { make, sync, server, numbers } = await behindAndLive();
        server.down = false;
        await sync.onEvent("message.created", message(105));
        await settle();
        const room = make();
        await room.open();
        expect(numbers(room)).toEqual(down(105, 66));
    });

    test("caught up, a live message stands right after the others, also later offline", async () => {
        const { make, sync, server, numbers } = await behindAndLive();
        server.down = false;
        await sync.catchUp("c1");
        await sync.onEvent("message.created", message(106));
        server.down = true;
        const room = make();
        await room.open();
        expect(numbers(room).slice(0, 2)).toEqual([106, 105]);
    });

    test("one's own, sent meanwhile, is not held back", async () => {
        const { make, sync, numbers } = await behindAndLive();
        await sync.onEvent("message.created", message(105, { sender: { userId: "me" } }));
        const room = make();
        await room.open();
        expect(numbers(room)[0]).toBe(105);
    });

    /** The copy has everything up to 100, and one that arrived live after a gap. */
    async function liveAfterGap() {
        const chat = await setup(range(1, 100));
        chat.server.time = message(100).tsSent;
        await chat.room.open();
        chat.room.close();
        await chat.store.save(message(105));
        chat.server.down = true;
        return chat;
    }

    test("offline, what is around it is shown up to where the copy has everything", async () => {
        const { make, numbers } = await liveAfterGap();
        const room = make({ at: message(95).id });
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", newer: "more" });
        expect(numbers(room)).toEqual(down(100, 55));
    });

    test("scrolling down does not end the chat where newer ones are held back", async () => {
        const { make, numbers } = await liveAfterGap();
        const room = make({ at: message(70).id });
        await room.open();
        for (let i = 0; i < 5; i += 1) await room.loadNewer();
        expect(numbers(room)[0]).toBe(100);
        expect(room.get().newer).toBe("more");
    });

    test("one that arrives live while looking does not make it missing", async () => {
        const { make, server, store, numbers } = await setup(range(1, 300));
        server.time = message(300).tsSent;
        const first = make();
        await first.open();
        first.close();
        server.history = range(1, 310);
        server.newDown = true;
        server.onTheWay = async () => {
            if (server.around.length) await store.save(message(311));
        };
        const room = make({ at: message(305).id });
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", newer: "more" });
        expect(numbers(room)[0]).toBe(310);
        expect(numbers(room)).toEqual(down(310, Number(numbers(room).at(-1))));
    });

    test("one kept by an earlier look is not shown beside the old copy", async () => {
        const { make, server, numbers } = await behind();
        server.newDown = true;
        const first = make({ at: message(800).id });
        await first.open();
        first.close();
        server.down = true;
        const room = make({ at: message(800).id });
        await room.open();
        expect(room.get()).toMatchObject({ target: "here", older: "failed", newer: "more" });
        expect(numbers(room)).toEqual([800]);
    });

    test("when the news arrive after all, what was apart is part of the chat", async () => {
        const { make, server, numbers } = await behind();
        server.newDown = true;
        const room = make({ at: message(800).id });
        await room.open();
        server.newDown = false;
        await room.onConnected();
        await settle();
        while (room.get().newer !== "end") await room.loadNewer();
        await room.loadOlder();
        expect(room.get().target).toBe("here");
        expect(numbers(room)).toEqual(down(900, Number(numbers(room).at(-1))));
        expect(Number(numbers(room).at(-1))).toBeLessThanOrEqual(760);
    });

    test("the next page fails: what is there stays, and can be asked for again", async () => {
        const { make, server, numbers } = await far(100);
        const room = make();
        await room.open();
        server.olderDown = true;
        await room.loadOlder();
        await room.loadNewer();
        expect(room.get()).toMatchObject({ older: "failed", newer: "more", target: "here" });
        expect(numbers(room)).toEqual(down(140, 60));
        server.olderDown = false;
        await room.loadOlder();
        expect(numbers(room)).toEqual(down(140, 1));
        expect(room.get().older).toBe("end");
    });
});

describe("a look-up that left a gap, then the chat opened as usual", () => {
    /** The copy has everything up to 300. 600 more came, and one of them was opened from a search. */
    async function lookedUp() {
        const chat = await setup(range(1, 300));
        chat.server.time = message(300).tsSent;
        await chat.room.open();
        chat.room.close();
        chat.server.history = range(1, 900);
        chat.server.time = message(900).tsSent;
        chat.server.newDown = true;
        const found = chat.make({ at: message(800).id });
        await found.open();
        found.close();
        chat.server.down = true;
        return chat;
    }

    test("offline it ends where the copy is complete", async () => {
        const { make, numbers } = await lookedUp();
        const room = make();
        await room.open();
        expect(room.get().status).toBe("ready");
        expect(numbers(room)).toEqual(down(300, 261));
    });

    test("one that arrives meanwhile is not put right after the old ones", async () => {
        const { make, numbers, store } = await lookedUp();
        const room = make();
        await room.open();
        await store.save(message(901));
        await settle();
        expect(numbers(room)).toEqual(down(300, 261));
    });

    test("what was looked up is there again once the chat caught up", async () => {
        const { make, server, numbers } = await lookedUp();
        const room = make();
        await room.open();
        server.down = false;
        server.newDown = false;
        await room.onConnected();
        await settle();
        expect(numbers(room)[0]).toBe(900);
        expect(numbers(room)).toEqual(down(900, Number(numbers(room).at(-1))));
        server.down = true;
        const again = make();
        await again.open();
        expect(numbers(again)[0]).toBe(900);
    });

    test("a look-up that reaches the copy hides nothing", async () => {
        const chat = await setup(range(1, 300));
        chat.server.time = message(300).tsSent;
        await chat.room.open();
        chat.room.close();
        chat.server.history = range(1, 320);
        chat.server.time = message(320).tsSent;
        chat.server.newDown = true;
        const found = chat.make({ at: message(310).id });
        await found.open();
        found.close();
        chat.server.down = true;
        const room = chat.make();
        await room.open();
        expect(chat.numbers(room)).toEqual(down(320, 281));
    });
});
