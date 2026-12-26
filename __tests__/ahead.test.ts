/** @jest-environment node */
/** What is fetched before it is first opened: with the app's own sync and database code. */
import { createStore, migrate } from "@/features/offline/store";
import { createAhead, MOST_CHATS } from "@shared/ahead";
import { type Api, ApiError } from "@shared/api";
import { createRoom } from "@shared/room";
import { createSync } from "@shared/sync";

import { nodeDatabase } from "./helpers/node-database";

const TIME = "2026-12-01T10:00:00.000Z";
const message = (channelId: string) => ({
    id: `${channelId}-m1`,
    channelId,
    seq: 1,
    sender: { userId: "ben" },
    body: [],
    bodyText: "hello",
    isThreadReply: false,
    tsSent: TIME,
    tsUpdated: TIME,
    deletedAt: null,
});

async function setup(ids: string[]) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const asked: string[] = [];
    const server = { down: new Set<string>(), refused: new Set<string>() };
    const api = {
        get: async (path: string) => {
            const [, channelId = "", timeline] = /channels\/([^/]+)\/(\w+)\/$/.exec(path) ?? [];
            asked.push(`${channelId}/${timeline}`);
            if (server.down.has(channelId)) throw new ApiError("offline");
            if (server.refused.has(channelId)) throw new ApiError("not-found", 404, true);
            const messages = timeline === "messages" ? [message(channelId)] : [];
            return { server_time: TIME, data: { messages } };
        },
    } as unknown as Api;
    const sync = createSync({
        store,
        api,
        send: async () => null,
        userId: "me",
        newId: () => "n",
    });
    const ahead = createAhead({
        chats: () => ids.map((id) => ({ id })),
        store,
        catchUp: sync.catchUp,
    });
    return { store, sync, ahead, api, asked, server };
}

test("chats that are not on the device are fetched in the order of the list", async () => {
    const { store, sync, ahead, api, asked } = await setup(["c1", "c2", "c3"]);
    await sync.catchUp("c2");
    asked.length = 0;

    await ahead.run();

    expect(asked).toEqual(["c1/messages", "c1/threads", "c3/messages", "c3/threads"]);
    // Opened for the first time, it is there before the server answers.
    const room = createRoom({
        channelId: "c3",
        store,
        api,
        catchUp: () => new Promise(() => {}),
        userId: "me",
        unread: null,
    });
    void room.open();
    await new Promise((done) => setTimeout(done, 20));
    expect(room.get()).toMatchObject({ status: "ready", messages: [{ id: "c3-m1" }] });
    room.close();

    asked.length = 0;
    await ahead.run();
    expect(asked).toEqual([]);
});

test("only the first ones of a long list are fetched", async () => {
    const ids = Array.from({ length: MOST_CHATS + 5 }, (_, i) => `c${i}`);
    const { ahead, asked } = await setup(ids);
    await ahead.run();
    expect(asked).toHaveLength(MOST_CHATS * 2);
});

test("without a way to the server it gives up, and goes on the next time", async () => {
    const ids = ["c1", "c2", "c3", "c4", "c5"];
    const { ahead, asked, server } = await setup(ids);
    ids.forEach((id) => server.down.add(id));
    await ahead.run();
    expect(asked).toEqual(["c1/messages", "c2/messages", "c3/messages"]);

    server.down.clear();
    server.down.add("c1");
    asked.length = 0;
    await ahead.run();
    // One that fails does not hold up those after it.
    expect(asked).toContain("c5/threads");
});

test("a chat that is not this person's leaves nothing", async () => {
    const { ahead, store, server } = await setup(["c1", "c2"]);
    server.refused.add("c1");
    await ahead.run();
    expect(await store.messages("c1")).toEqual([]);
    expect(await store.messages("c2")).toHaveLength(1);
});

test("after a sign-out nothing more is asked for", async () => {
    const { ahead, asked } = await setup(["c1", "c2"]);
    const run = ahead.run();
    ahead.stop();
    await run;
    expect(asked.length).toBeLessThanOrEqual(2);
});
