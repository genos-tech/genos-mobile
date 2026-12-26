/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { findLinked, type LinkedOptions } from "@shared/linked";
import type { Message } from "@shared/messages";

import { nodeDatabase } from "./helpers/node-database";

const message = (seq: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(Date.UTC(2026, 0, 1) + seq * 60_000).toISOString();
    return {
        id: `m${seq}`,
        channelId: "c1",
        seq,
        isThreadReply: false,
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};

/** The server finds what the device does not have. */
async function setup(onDevice: Message[], onServer: Message[] = []) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    await store.saveAll(onDevice);
    const asked: Record<string, string | undefined>[] = [];
    const server = { down: false };
    const api = {
        get: async (path: string, query: Record<string, string | undefined>) => {
            expect(path).toBe("/api/v3/channels/c1/messages/around/");
            if (server.down) throw new ApiError("offline");
            asked.push(query);
            const found = onServer.find((m) =>
                query.seq
                    ? m.seq === Number(query.seq) &&
                      (query.thread_root_id
                          ? m.threadRootId === query.thread_root_id
                          : !m.isThreadReply)
                    : m.taskId === Number(query.task_id) && !m.isThreadReply
            );
            if (!found) throw new ApiError("not-found", 404, true);
            return { messageId: found.id };
        },
    } as unknown as Api;
    const find = (
        link: Pick<LinkedOptions, "kind" | "threadId" | "messageId">,
        from: Api | null = api
    ) => findLinked({ store, api: from, channelId: "c1", ...link });
    return { find, asked, server };
}

const reply = (seq: number, root: string, over: Partial<Message> = {}) =>
    message(seq, { isThreadReply: true, threadRootId: root, ...over });

test("ids need no looking up", async () => {
    const { find, asked } = await setup([]);
    expect(await find({ kind: 2, threadId: "r1", messageId: "x" })).toEqual({
        rootId: "r1",
        messageId: "x",
    });
    expect(await find({ kind: 2, threadId: "r1" })).toEqual({ rootId: "r1", messageId: null });
    expect(asked).toEqual([]);
});

test("a number is a place in the chat, found on the device without asking", async () => {
    const { find, asked, server } = await setup([message(4), message(5)]);
    server.down = true;
    expect(await find({ kind: 2, messageId: "5" })).toEqual({ rootId: null, messageId: "m5" });
    expect(asked).toEqual([]);
});

test("a message the device does not have is asked for by its number", async () => {
    const { find, asked } = await setup([], [message(5)]);
    expect(await find({ kind: 1, messageId: "5" })).toEqual({ rootId: null, messageId: "m5" });
    expect(asked).toEqual([{ seq: "5", before: "0", after: "0" }]);
});

test("in a project chat a number is a task's, also for its thread", async () => {
    const card = message(9, { taskId: 57 });
    const { find, asked } = await setup([], [card, reply(12, "m9"), message(57)]);
    expect(await find({ kind: 3, messageId: "57" })).toEqual({ rootId: null, messageId: "m9" });
    expect(await find({ kind: 3, threadId: "57", messageId: "12" })).toEqual({
        rootId: "m9",
        messageId: "m12",
    });
    expect(asked.map((query) => Object.keys(query)[0])).toEqual(["task_id", "task_id", "seq"]);
    expect(asked.at(-1)).toMatchObject({ thread_root_id: "m9" });
});

test("a project chat's number that no card has is a place in the chat", async () => {
    const { find } = await setup([message(3)]);
    expect(await find({ kind: 3, messageId: "3" })).toEqual({ rootId: null, messageId: "m3" });
});

test("on the device too: a task's card, and a reply in its thread only", async () => {
    const { find, server } = await setup([
        message(9, { taskId: 57 }),
        reply(12, "m9"),
        reply(13, "m1"),
    ]);
    server.down = true;
    expect(await find({ kind: 3, threadId: "57", messageId: "12" })).toEqual({
        rootId: "m9",
        messageId: "m12",
    });
});

test("a chat the list does not have: the task's number, then the place", async () => {
    const { find, asked } = await setup([], [message(5)]);
    expect(await find({ kind: undefined, messageId: "5" })).toMatchObject({ messageId: "m5" });
    expect(asked.map((query) => Object.keys(query)[0])).toEqual(["task_id", "seq"]);
});

test("nothing there for this person: null", async () => {
    const { find } = await setup([message(5, { deletedAt: "2026-01-02" })]);
    expect(await find({ kind: 2, messageId: "5" })).toBeNull();
    expect(await find({ kind: 3, threadId: "8" })).toBeNull();
    // With no server there is only the device.
    expect(await find({ kind: 2, messageId: "6" }, null)).toBeNull();
});

test("without an answer it cannot be said", async () => {
    const { find, server } = await setup([]);
    server.down = true;
    await expect(find({ kind: 2, messageId: "5" })).rejects.toMatchObject({ kind: "offline" });
});
