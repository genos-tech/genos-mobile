/** @jest-environment node */
/** The limit of the database: the oldest messages leave the device, the chats stay whole. */
import { createStore, KEEP_EACH, migrate } from "@/features/offline/store";
import type { Delta, Message } from "@shared/messages";

import { nodeDatabase } from "./helpers/node-database";

const START = Date.UTC(2026, 0, 1);
const message = (channelId: string, n: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START + n * 60_000).toISOString();
    return {
        id: `${channelId}-${String(n).padStart(5, "0")}`,
        channelId,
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
const reply = (channelId: string, n: number) =>
    message(channelId, n, { isThreadReply: true, threadRootId: `${channelId}-root` });
const delta = (messages: Message[]) =>
    ({ data: { messages }, server_time: "2026-02-01T00:00:00Z" }) as Delta;
const range = <T>(from: number, to: number, make: (n: number) => T) =>
    Array.from({ length: to - from + 1 }, (_, i) => make(from + i));

async function setup() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const changed: string[] = [];
    store.onChange((change) => {
        if (change.kind === "chat") changed.push(change.channelId);
    });
    // "old" was written first, "new" after all of it; each past what a chat keeps whatever.
    await store.applyDelta("old", "main", delta(range(1, 150, (n) => message("old", n))));
    await store.applyDelta("old", "threads", delta(range(151, 270, (n) => reply("old", n))));
    await store.applyDelta("new", "main", delta(range(1001, 1200, (n) => message("new", n))));
    await db.run("INSERT INTO mark (key, value) VALUES ('thread.full.old.old-root', '1')");
    await store.setDraft("old", "half typed");
    changed.length = 0;
    return { db, store, changed };
}

test("nothing leaves a database that is under its limit", async () => {
    const { store, changed } = await setup();
    await store.trim();
    await store.trim({ over: 100 * 1024 * 1024, messages: 0 });
    expect(await store.messages("old")).toHaveLength(270);
    expect(changed).toEqual([]);
});

test("over it, the oldest go, and every chat keeps its newest ones", async () => {
    const { db, store, changed } = await setup();
    // As much as the newest 120 take: all of them are in "new".
    const [{ bytes }] = (await db.all<{ bytes: number }>(
        `SELECT sum(length(CAST(json AS BLOB)) + length(CAST(words AS BLOB))) AS bytes
         FROM (SELECT * FROM message ORDER BY ts_sent DESC LIMIT 120)`
    )) as [{ bytes: number }];

    await store.trim({ over: 0, messages: bytes });

    const main = async (channelId: string) =>
        (await store.page(channelId, null, 1000)).map((one) => one.seq);
    expect(await main("new")).toEqual(
        range(1001, 1200, (n) => n)
            .reverse()
            .slice(0, 120)
    );
    expect(await main("old")).toEqual(range(51, 150, (n) => n).reverse());
    expect(await store.replies("old-root")).toHaveLength(KEEP_EACH);
    expect(changed.sort()).toEqual(["new", "old"]);
    // What is older is asked for again: the chat does not end here, and the thread is not whole.
    expect(await store.oldest("old")).toEqual({ id: "old-00051", end: false });
    expect(await store.oldest("new")).toEqual({ id: "new-01081", end: false });
    expect(await store.gaveAll("old", "old-root")).toBe(false);
    // What the person typed stays.
    expect(await store.drafts()).toEqual({ old: "half typed" });
});

test("a chat that is on the screen keeps all it has", async () => {
    const { store, changed } = await setup();
    await store.trim({ over: 0, messages: 0 }, ["old"]);
    expect(await store.messages("old")).toHaveLength(270);
    expect(await store.page("new", null, 1000)).toHaveLength(KEEP_EACH);
    expect(changed).toEqual(["new"]);
});
