/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { createActions } from "@shared/actions";
import { type Api, ApiError } from "@shared/api";
import type { Message } from "@shared/messages";
import { applyReaction, groupReactions, reactionsOf } from "@shared/reactions";
import { createReads } from "@shared/reads";
import { createRoom } from "@shared/room";
import { createSync } from "@shared/sync";
import { createThread } from "@shared/thread";

import { nodeDatabase } from "./helpers/node-database";

const START = Date.UTC(2026, 0, 1);
const message = (n: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START + n * 60_000).toISOString();
    return {
        id: `m${n}`,
        channelId: "c1",
        channelKind: 2,
        seq: n,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben" },
        body: [],
        bodyText: `text ${n}`,
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const reply = (n: number, over: Partial<Message> = {}) =>
    message(n, { isThreadReply: true, parentId: "m1", threadRootId: "m1", ...over });
const by = (name: string) => ({ sender: { userId: name.toLowerCase(), userName: name } });
const thumb = (userId: string, id = `r-${userId}`) => ({
    id,
    emoji: "👍",
    user: { userId, userName: userId },
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const open: { close(): void }[] = [];
afterEach(() => open.splice(0).forEach((one) => one.close()));

async function setup(main: Message[], replies: Message[]) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const server = {
        down: false,
        notThere: false,
        main,
        replies,
        single: {} as Record<string, Message>,
        onTheWay: async () => {},
        olderDown: false,
        /** A thread's replies, a page at a time: `before` is the oldest reply already held. */
        older: (
            _: string | undefined
        ):
            | { messages: Message[]; hasMore: boolean }
            | Promise<{ messages: Message[]; hasMore: boolean }> => ({
            messages: server.replies,
            hasMore: false,
        }),
    };
    const asked: string[] = [];
    const pages: Record<string, unknown>[] = [];
    const api = {
        get: async (path: string, query: Record<string, string> = {}) => {
            if (server.down) throw new ApiError("offline");
            if (path === "/api/v3/channels/c1/messages/older/") {
                pages.push(JSON.parse(JSON.stringify(query)));
                if (server.olderDown) throw new ApiError("offline");
                return server.older(query.before);
            }
            const one = /\/messages\/([^/]+)\/$/.exec(path)?.[1];
            if (path.includes("/api/v3/messages/") && one) {
                asked.push(one);
                if (server.notThere) throw new ApiError("not-found", 404, true);
                return server.single[one];
            }
            const messages = path.endsWith("/threads/") ? server.replies : server.main;
            const answer = { server_time: message(9e4).tsSent, data: { messages } };
            await server.onTheWay();
            return answer;
        },
    } as unknown as Api;
    const sent: { name: string; payload: Record<string, unknown> }[] = [];
    const link: { answer: (name: string, payload: Record<string, unknown>) => unknown } = {
        answer: () => ({ ok: true }),
    };
    const send = async (name: string, payload: unknown) => {
        sent.push({ name, payload: payload as Record<string, unknown> });
        return link.answer(name, payload as Record<string, unknown>);
    };
    let ids = 0;
    const sync = createSync({ store, api, send, userId: "me", newId: () => `u${++ids}` });
    const refresh = jest.fn(async () => true);
    const actions = createActions({ store, send, me: { userId: "me", userName: "Me" }, refresh });
    const thread = createThread({
        channelId: "c1",
        rootId: "m1",
        store,
        api,
        catchUp: sync.catchUp,
    });
    open.push(thread, { close: () => sync.stop() });
    const texts = () => thread.get().replies.map((m) => m.bodyText);
    return { store, server, sent, link, sync, actions, refresh, thread, texts, api, asked, pages };
}

test("a thread: its message, its replies once, newest first", async () => {
    const other = reply(4, { threadRootId: "m2" });
    const { thread, store, texts } = await setup(
        [message(1, { replyCount: 2 }), message(2)],
        [reply(2), reply(3), other]
    );
    await thread.open();
    expect(thread.get()).toMatchObject({ status: "ready", root: { id: "m1" }, missing: 0 });
    expect(texts()).toEqual(["text 3", "text 2"]);
    const [, second] = thread.get().replies;
    await store.save(reply(5));
    await store.save(reply(5));
    await store.save(reply(6, { threadRootId: "m2" }));
    await settle();
    expect(texts()).toEqual(["text 5", "text 3", "text 2"]);
    expect(thread.get().replies[2]).toBe(second);
});

test("a thread seen once is there without a connection; one never seen says so", async () => {
    const { thread, server, texts } = await setup([message(1)], [reply(2)]);
    server.down = true;
    await thread.open();
    expect(thread.get().status).toBe("failed");
    server.down = false;
    await thread.onConnected();
    expect(thread.get().status).toBe("ready");
    thread.close();
    server.down = true;
    await thread.open();
    expect(thread.get().status).toBe("ready");
    expect(texts()).toEqual(["text 2"]);
});

test("the message of an old thread is fetched", async () => {
    const { thread, server, store } = await setup([message(7)], [reply(8)]);
    server.single.m1 = message(1, { replyCount: 30 });
    await thread.open();
    expect(thread.get()).toMatchObject({ status: "ready", root: { id: "m1" }, missing: 0 });
    await store.react("m1", { kind: "add", reaction: thumb("ben") });
    await settle();
    expect(reactionsOf(thread.get().root!)).toHaveLength(1);
});

const PAGES: Record<string, { messages: Message[]; hasMore: boolean }> = {
    "": { messages: [reply(4), reply(5), reply(6)], hasMore: true },
    m4: { messages: [reply(2), reply(3)], hasMore: false },
};
const OLDEST_FIRST = ["text 6", "text 5", "text 4", "text 3", "text 2"];

test("the older replies of a thread are asked for, page by page, until all are here", async () => {
    const { thread, server, texts, pages } = await setup(
        [message(1, { replyCount: 5 })],
        [reply(5), reply(6)]
    );
    server.older = (before) => PAGES[before ?? ""]!;
    await thread.open();
    expect(texts()).toEqual(OLDEST_FIRST);
    expect(thread.get()).toMatchObject({ status: "ready", missing: 0, older: "idle" });
    expect(pages).toEqual([{ thread_root_id: "m1" }, { thread_root_id: "m1", before: "m4" }]);
});

test("a thread whose replies are all here asks for no page of them", async () => {
    const { thread, pages } = await setup([message(1, { replyCount: 2 })], [reply(2), reply(3)]);
    await thread.open();
    expect(thread.get()).toMatchObject({ missing: 0, older: "idle" });
    expect(pages).toEqual([]);
});

test("replies that are there show while the older ones are on their way", async () => {
    const { thread, server, texts } = await setup([message(1, { replyCount: 5 })], [reply(6)]);
    let during: unknown;
    server.older = () => {
        during = { ...thread.get(), replies: texts() };
        return { messages: [2, 3, 4, 5, 6].map((n) => reply(n)), hasMore: false };
    };
    await thread.open();
    expect(during).toMatchObject({
        status: "ready",
        older: "loading",
        missing: 4,
        replies: ["text 6"],
    });
});

test("older replies that could not be loaded are said, and asked for again", async () => {
    const { thread, server, texts } = await setup([message(1, { replyCount: 5 })], [reply(6)]);
    server.older = (before) => PAGES[before ?? ""]!;
    server.olderDown = true;
    await thread.open();
    expect(thread.get()).toMatchObject({ status: "ready", older: "failed", missing: 4 });
    // A reply that is not here may still be there.
    expect(thread.get().complete).toBe(false);
    expect(texts()).toEqual(["text 6"]);
    server.olderDown = false;
    await thread.onConnected();
    expect(thread.get()).toMatchObject({ older: "idle", missing: 0, complete: true });
    expect(texts()).toEqual(OLDEST_FIRST);
});

test("what the server gives is all there is, such as in a plan with a history limit", async () => {
    const { thread, server, pages } = await setup([message(1, { replyCount: 30 })], [reply(8)]);
    server.older = () => ({ messages: [reply(7), reply(8)], hasMore: false });
    await thread.open();
    expect(thread.get()).toMatchObject({ missing: 0, older: "idle" });
    expect(thread.get().replies).toHaveLength(2);
    expect(pages).toHaveLength(1);
});

test("a page that goes no further back ends the asking", async () => {
    const { thread, server, pages } = await setup([message(1, { replyCount: 9 })], [reply(8)]);
    server.older = () => ({ messages: [reply(7)], hasMore: true });
    await thread.open();
    expect(pages).toHaveLength(2);
    expect(thread.get()).toMatchObject({ older: "failed" });
});

test("only replies of this thread are taken from a page of them", async () => {
    const { thread, server, store, texts } = await setup(
        [message(1, { replyCount: 2 })],
        [reply(3)]
    );
    const stray = [message(9), reply(10, { threadRootId: "m2" })];
    server.older = () => ({ messages: [reply(2), ...stray], hasMore: false });
    await thread.open();
    expect(texts()).toEqual(["text 3", "text 2"]);
    expect(await store.byIds(["m9", "m10"])).toEqual([]);
});

test("a chat that is fetched anew has its older replies asked for again", async () => {
    const { thread, server, store, texts } = await setup(
        [message(1, { replyCount: 2 })],
        [reply(3)]
    );
    server.older = () => ({ messages: [reply(2), reply(3)], hasMore: false });
    await thread.open();
    expect(texts()).toEqual(["text 3", "text 2"]);
    await store.applyDelta("c1", "threads", {
        server_time: message(20).tsSent,
        force_full_reload: true,
        data: { messages: [reply(3)] },
    });
    await settle();
    await settle();
    expect(texts()).toEqual(["text 3", "text 2"]);
});

/** A thread whose message counts more replies than the server gives, as under a plan's limit. */
async function fewerThanCounted() {
    const parts = await setup([message(1, { replyCount: 30 })], [reply(8)]);
    parts.server.single.m1 = message(1, { replyCount: 30 });
    parts.server.older = () => ({ messages: [reply(7), reply(8)], hasMore: false });
    const again = () => {
        const thread = createThread({
            channelId: "c1",
            rootId: "m1",
            store: parts.store,
            api: parts.api,
            catchUp: parts.sync.catchUp,
        });
        open.push(thread);
        return thread;
    };
    await parts.thread.open();
    parts.thread.close();
    return { ...parts, again };
}

test("a thread the server gave in full is not paged again when it is opened again", async () => {
    const { again, pages } = await fewerThanCounted();
    const thread = again();
    const seen: number[] = [];
    thread.subscribe(() => seen.push(thread.get().missing));
    await thread.open();
    expect(pages).toHaveLength(1);
    expect(thread.get()).toMatchObject({ status: "ready", missing: 0, older: "idle" });
    // No line for missing replies comes and goes on the way.
    expect(seen.every((missing) => missing === 0)).toBe(true);
});

test.each(["main", "threads"] as const)(
    "and it is paged again once the %s part of its chat is fetched anew",
    async (timeline) => {
        const { again, pages, store } = await fewerThanCounted();
        await store.applyDelta("c1", timeline, {
            server_time: message(20).tsSent,
            force_full_reload: true,
            data: {
                messages: timeline === "main" ? [message(1, { replyCount: 30 })] : [reply(8)],
            },
        });
        await again().open();
        expect(pages).toHaveLength(2);
    }
);

test("and also after its chat left the device and came back", async () => {
    const { again, pages, store } = await fewerThanCounted();
    await store.forget("c1");
    await again().open();
    expect(pages).toHaveLength(2);
});

test("a thread whose pages did not reach the end is paged again", async () => {
    const { thread, server, pages } = await setup([message(1, { replyCount: 9 })], [reply(8)]);
    server.older = () => ({ messages: [reply(7)], hasMore: true });
    await thread.open();
    thread.close();
    await thread.open();
    expect(pages).toHaveLength(4);
});

/** A thread whose page of older replies is held back, with what happens in the meantime. */
async function pageOnItsWay(meanwhile: (parts: Awaited<ReturnType<typeof setup>>) => unknown) {
    const parts = await setup([message(1, { replyCount: 3 })], [reply(4)]);
    let asked = 0;
    let arrive = () => {};
    parts.server.older = () => {
        asked += 1;
        const page = { messages: [reply(2), reply(3)], hasMore: false };
        if (asked > 1) return { messages: [reply(3), reply(4)], hasMore: false };
        return new Promise((done) => (arrive = () => done(page)));
    };
    const opened = parts.thread.open();
    while (!asked) await settle();
    await meanwhile(parts);
    arrive();
    await opened;
    await settle();
    const kept = (await parts.store.replies("m1")).map((one) => one.id);
    return { ...parts, kept, asked: () => asked };
}
const deletes = (...ids: string[]) => ({
    server_time: message(20).tsSent,
    data: { messages: [], deletes: ids },
});

test("a chat that was forgotten while a page was on its way keeps nothing of it", async () => {
    const { kept } = await pageOnItsWay(({ store }) => store.forget("c1"));
    expect(kept).toEqual([]);
});

test("a reply deleted while its page was on the way stays deleted", async () => {
    const { kept } = await pageOnItsWay(({ store }) =>
        store.applyDelta("c1", "threads", deletes("m2"))
    );
    expect(kept).toEqual(["m4", "m3"]);
});

test("a page asked for before the chat was fetched anew is dropped, and asked again", async () => {
    const { kept, asked } = await pageOnItsWay(({ store }) =>
        store.applyDelta("c1", "threads", {
            server_time: message(20).tsSent,
            force_full_reload: true,
            data: { messages: [reply(4)] },
        })
    );
    expect(asked()).toBe(2);
    expect(kept).toEqual(["m4", "m3"]);
});

test("a thread that was left while a page was on its way writes nothing more", async () => {
    const { kept } = await pageOnItsWay(({ thread }) => thread.close());
    expect(kept).toEqual(["m4"]);
});

test("a thread left and opened again while a page was on its way asks again", async () => {
    const { kept, thread } = await pageOnItsWay(({ thread }) => {
        thread.close();
        void thread.open();
        return settle();
    });
    expect(kept).toEqual(["m4", "m3"]);
    expect(thread.get()).toMatchObject({ older: "idle", missing: 0 });
});

test("a count that the server lowered without a word is asked for, not taken as a gap", async () => {
    const { thread, server, store, asked } = await setup(
        [message(1, { replyCount: 3 })],
        [reply(2), reply(3)]
    );
    server.single.m1 = message(1, { replyCount: 2 });
    await thread.open();
    expect(thread.get()).toMatchObject({ status: "ready", missing: 0 });
    expect((await store.byIds(["m1"]))[0]!.replyCount).toBe(2);
    expect(asked).toEqual(["m1"]);
    // A reply that is deleted now leaves before the new count is here.
    await store.patch("m2", { deletedAt: "x" });
    await settle();
    expect(thread.get()).toMatchObject({ missing: 0, replies: [{ id: "m3" }] });
});

test("a thread whose message the server does not give is gone, not failed", async () => {
    const { thread, server } = await setup([message(7)], [reply(8)]);
    server.notThere = true;
    await thread.open();
    expect(thread.get().status).toBe("gone");
});

test("a first load that failed ends when the replies come another way", async () => {
    const { thread, server, sync, texts } = await setup([message(1)], [reply(2)]);
    server.down = true;
    const opening = thread.open();
    await thread.onConnected();
    await opening;
    expect(thread.get().status).toBe("failed");
    server.down = false;
    await sync.catchUp("c1");
    await settle();
    expect(thread.get().status).toBe("ready");
    expect(texts()).toEqual(["text 2"]);
});

test("a reply written here is one row, and an edit does not make it another", async () => {
    const { thread, sync, link, texts } = await setup([message(1)], []);
    await thread.open();
    link.answer = () => null;
    await sync.write({ channelId: "c1", parentId: "m1", body: [], bodyText: "mine" });
    await sync.write({ channelId: "c1", parentId: "m2", body: [], bodyText: "elsewhere" });
    await settle();
    expect(thread.get().unsent.map((u) => u.bodyText)).toEqual(["mine"]);
    link.answer = (_, p) => {
        const n = p.parent_id === "m1" ? 9 : 10;
        const at = { bodyText: p.body_text, threadRootId: p.parent_id };
        return { ok: true, data: reply(n, at) };
    };
    await sync.flush();
    await settle();
    expect(texts()).toEqual(["mine"]);
    expect(thread.get().unsent).toEqual([]);
    const [mine] = thread.get().replies;
    expect(thread.keyOf(mine!)).toBe("u1");
    const edited = reply(9, { bodyText: "changed", tsUpdated: message(20).tsSent });
    await sync.onEvent("message.updated", { ...edited, correlation_id: "e1" });
    await settle();
    expect(texts()).toEqual(["changed"]);
    expect(thread.keyOf(thread.get().replies[0]!)).toBe("u1");
});

test("a deleted reply leaves; a deleted message closes its thread", async () => {
    const { thread, store, texts } = await setup([message(1)], [reply(2), reply(3)]);
    await thread.open();
    await store.patch("m2", { deletedAt: "x" });
    await settle();
    expect(texts()).toEqual(["text 3"]);
    // Something about a message that is not here is not about this thread.
    await store.patch("gone", { replyCount: 1 });
    await store.remove(["m1"]);
    await settle();
    expect(thread.get().status).toBe("gone");
});

test("the row under a message: who answered last, live", async () => {
    const { store, sync, api } = await setup(
        [message(1, { replyCount: 4 }), message(2)],
        [reply(3, by("Clara")), reply(4, by("Ben")), reply(5, by("Clara")), reply(6, by("Aiko"))]
    );
    const catchUp = sync.catchUp;
    const room = createRoom({ channelId: "c1", store, api, catchUp, userId: "me", unread: null });
    open.push(room);
    await room.open();
    await settle();
    expect(room.get().threads).toEqual({
        m1: { people: ["Aiko", "Clara", "Ben"], last: message(6).tsSent },
    });
    const { messages, threads } = room.get();
    await store.save(message(2, { bodyText: "new", tsUpdated: message(9).tsSent }));
    await settle();
    expect(room.get().threads).toBe(threads);
    await store.save(reply(7, by("Daniel")));
    await settle();
    expect(room.get().threads.m1!.people).toEqual(["Daniel", "Aiko", "Clara"]);
    // The message itself did not change, so only the row is drawn again.
    expect(room.get().messages.at(-1)).toBe(messages.at(-1));
});

test("a chat tells which message has a reply that could not be sent", async () => {
    const { store, sync, api, link } = await setup([message(1)], []);
    const catchUp = sync.catchUp;
    const room = createRoom({ channelId: "c1", store, api, catchUp, userId: "me", unread: null });
    open.push(room);
    await room.open();
    link.answer = () => null;
    await sync.write({ channelId: "c1", parentId: "m1", body: [], bodyText: "mine" });
    await settle();
    expect(room.get()).toMatchObject({ unsent: [], failedIn: [] });
    link.answer = () => ({ ok: false, code: "FORBIDDEN", status: 403 });
    await sync.flush();
    await settle();
    expect(room.get()).toMatchObject({ unsent: [], failedIn: ["m1"] });
});

test("reactions: one for a person and an emoji, whatever comes twice", () => {
    const add = (list: ReturnType<typeof reactionsOf>, reaction: ReturnType<typeof thumb>) =>
        applyReaction(list, { kind: "add", reaction });
    const twice = add(add(add([], thumb("me", "mine")), thumb("ben")), thumb("me", "r1"));
    expect(twice.map((r) => r.id)).toEqual(["r1", "r-ben"]);
    const shown = groupReactions(message(1, { reactions: [...twice, "junk", null] }), "me");
    expect(shown).toEqual([{ emoji: "👍", count: 2, mine: true, names: ["me", "ben"] }]);
    const gone = applyReaction(twice, { kind: "remove", userId: "me", emoji: "👍" });
    expect(gone.map((r) => r.id)).toEqual(["r-ben"]);
});

test("live reactions are applied, also while an older answer is on its way", async () => {
    const { store, sync, server } = await setup([message(1)], []);
    await sync.catchUp("c1");
    let first = true;
    server.onTheWay = async () => {
        if (!first) return;
        first = false;
        server.main = [message(1, { reactions: [thumb("ben")] })];
        await sync.onEvent("reaction.added", {
            messageId: "m1",
            channelId: "c1",
            reaction: thumb("ben"),
        });
    };
    await sync.catchUp("c1");
    expect(reactionsOf((await store.byIds(["m1"]))[0]!)).toEqual([thumb("ben")]);
    const event = { messageId: "m1", channelId: "c1", userId: "ben", emoji: "👍" };
    await sync.onEvent("reaction.removed", event);
    await sync.onEvent("reaction.removed", event);
    await sync.onEvent("reaction.removed", { messageId: "m1" });
    expect(reactionsOf((await store.byIds(["m1"]))[0]!)).toEqual([]);
});

describe("what a person does to a message", () => {
    const now = async ({ store }: Awaited<ReturnType<typeof setup>>) =>
        (await store.byIds(["m1"]))[0]!;

    test("a reaction shows at once, and goes when it was refused", async () => {
        const all = await setup([message(1)], []);
        await all.store.save(message(1));
        let during: number | undefined;
        all.link.answer = () => null;
        const { react } = all.actions;
        all.link.answer = (() => async () => {
            during = reactionsOf(await now(all)).length;
            return { ok: false, code: "FORBIDDEN" };
        })();
        expect(await react(message(1), "👍")).toBe("refused");
        expect(during).toBe(1);
        expect(reactionsOf(await now(all))).toEqual([]);
        all.link.answer = () => ({ ok: true });
        expect(await react(message(1), "👍")).toBe("done");
        const mine = await now(all);
        expect(groupReactions(mine, "me")).toMatchObject([{ count: 1, mine: true }]);
        expect(await react(mine, "👍")).toBe("done");
        expect(reactionsOf(await now(all))).toEqual([]);
        expect(all.sent.map((one) => one.name)).toEqual([
            "reaction.add",
            "reaction.add",
            "reaction.remove",
        ]);
        expect(all.sent[0]!.payload).toEqual({
            message_id: "m1",
            channel_id: "c1",
            channel_kind: 2,
            emoji: "👍",
        });
        expect(all.refresh).not.toHaveBeenCalled();
    });

    test("two taps without an answer leave what was there", async () => {
        const all = await setup([], []);
        const seen = async () =>
            groupReactions(await now(all), "me").map((r) => [r.mine, r.count].join());
        await all.store.save(message(1));
        all.link.answer = () => null;
        const first = all.actions.react(message(1), "👍");
        await settle();
        const second = all.actions.react(message(1, { reactions: [thumb("me")] }), "👍");
        expect(await Promise.all([first, second])).toEqual(["offline", "offline"]);
        expect(await seen()).toEqual([]);
        const mine = message(2, { id: "m1", reactions: [thumb("me", "r1")] });
        await all.store.save(mine);
        expect(await all.actions.react(mine, "👍")).toBe("offline");
        expect(reactionsOf(await now(all))).toEqual([thumb("me", "r1")]);
    });

    test("without an answer nothing is claimed, and the chat is asked", async () => {
        const all = await setup([], []);
        await all.store.save(message(1));
        all.link.answer = () => null;
        expect(await all.actions.edit(message(1), [], "new")).toBe("offline");
        expect(await all.actions.remove(message(1))).toBe("offline");
        expect(await now(all)).toEqual(message(1));
        expect(all.refresh).toHaveBeenCalledTimes(2);
    });

    test("an edit and a deletion are kept once the server has them", async () => {
        const all = await setup([], []);
        await all.store.save(message(1));
        const edited = message(1, { bodyText: "new", tsUpdated: message(5).tsSent });
        all.link.answer = () => ({ ok: true, data: edited });
        expect(await all.actions.edit(message(1), ["b"], "new")).toBe("done");
        expect((await now(all)).bodyText).toBe("new");
        all.link.answer = () => ({ ok: true });
        expect(await all.actions.remove(reply(1, { id: "m1" }))).toBe("done");
        expect(await now(all)).toMatchObject({ deletedAt: expect.any(String), bodyText: "" });
        expect(all.sent.at(-1)!.payload.parent_id).toBe("m1");
    });
});

test("a thread is read on its own, next to its chat", async () => {
    const marks = new Map<string, string>();
    const sent: unknown[] = [];
    const reads = createReads({
        store: {
            mark: async (key) => marks.get(key) ?? null,
            setMark: async (key, value) => void marks.set(key, value),
            unreadAfter: async () => null,
        },
        userId: "me",
        send: async (_, payload) => {
            sent.push(payload);
            return { ok: true };
        },
    });
    reads.seen(message(5));
    expect(reads.seen(reply(3), "m1")).toBe(true);
    await reads.flush();
    reads.stop();
    expect(sent).toEqual([
        { channel_id: "c1", last_read_message_id: "m5", thread_root_id: null },
        { channel_id: "c1", last_read_message_id: "m3", thread_root_id: "m1" },
    ]);
});
