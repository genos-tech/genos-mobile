/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { getMessages } from "@/i18n";
import { type Api, ApiError } from "@shared/api";
import { type AppDrafts, createAppDrafts, draftForField, draftLines } from "@shared/app-drafts";
import { compose, joinDrafts } from "@shared/compose";
import { htmlToBlocks, RICH, sameBody } from "@shared/rich";

import { nodeDatabase } from "./helpers/node-database";

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-12-26T10:00:00Z");
const refs = getMessages().chats.row.refs;

const text = (value: string, styles = {}) => ({ type: "text", text: value, styles });
const block = (type: string, content: unknown, more = {}) => ({
    type,
    props: {},
    content,
    children: [],
    ...more,
});
const line = (value: string) => block("paragraph", [text(value)]);

const row = (id: string, chat = "c1", thread: string | null = null, more = {}) => ({
    id,
    channel_id: chat,
    thread_root_id: thread,
    body: [line(`words of ${id}`)],
    body_text: `words of ${id}`,
    app: "claude",
    updated_at: "2026-12-26T09:00:00Z",
    expires_at: new Date(NOW + DAY).toISOString(),
    ...more,
});

const made: AppDrafts[] = [];
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => jest.useFakeTimers({ doNotFake: ["setImmediate"], now: NOW }));
afterEach(() => {
    made.splice(0).forEach((drafts) => drafts.stop());
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
});

async function setup(rows: ReturnType<typeof row>[] = [row("d1")]) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const server = {
        on: true,
        down: false,
        rows,
        asked: [] as string[],
        erased: [] as string[],
        beforeAnswer: async () => {},
    };
    const api = {
        async get(path: string) {
            server.asked.push(path);
            if (server.down) throw new ApiError("offline");
            if (path === "/api/v2/runtime-config/") return server.on ? { chat_drafts: true } : {};
            const drafts = [...server.rows];
            await server.beforeAnswer();
            return { drafts };
        },
        async delete(path: string) {
            if (server.down) throw new ApiError("offline");
            const id = path.split("/").at(-2)!;
            server.erased.push(id);
            server.rows = server.rows.filter((one) => one.id !== id);
        },
    } as unknown as Api;
    const start = async (connect = true) => {
        const isHere = (chat: string) => chat !== "elsewhere";
        const drafts = createAppDrafts({ store, api, isHere, undoMs: () => 5_000 });
        made.push(drafts);
        await drafts.open();
        if (connect) await drafts.onConnected();
        return drafts;
    };
    const write = (draftId: string | undefined, correlationId = "u1") =>
        store.addUnsent({
            correlationId,
            channelId: "c1",
            parentId: null,
            body: [line("x")],
            bodyText: "x",
            createdAt: NOW,
            failed: false,
            ...(draftId && { draftId }),
        });
    return { store, server, start, write };
}

const shown = (drafts: AppDrafts) =>
    Object.fromEntries(
        [...drafts.get()].map(([field, one]) => [field, [one.draft.id, one.state]])
    );

test("nothing is asked for or shown while the server does not offer drafts", async () => {
    const { server, start } = await setup();
    server.on = false;
    const drafts = await start();
    await drafts.refresh();
    expect(server.asked).toEqual(["/api/v2/runtime-config/"]);
    expect(shown(drafts)).toEqual({});
});

test("one for a chat and one for a thread, by where they go, and never one that is over", async () => {
    const { start } = await setup([
        row("d1"),
        row("d2", "c1", "m9", { app: "chatgpt" }),
        row("d3", "c3", null, { app: "someone" }),
        row("d4", "c4", null, { expires_at: new Date(NOW - 1).toISOString() }),
        row("d5", "c5", null, { body: [] }),
    ]);
    const drafts = await start();
    expect(shown(drafts)).toEqual({
        c1: ["d1", "waiting"],
        m9: ["d2", "waiting"],
        c3: ["d3", "waiting"],
    });
    expect([...drafts.get().values()].map(({ draft }) => draft.app)).toEqual([
        "claude",
        "chatgpt",
        null,
    ]);
});

test("what is known stays on the device, also which one is in the field", async () => {
    const { server, start } = await setup();
    (await start()).use("c1");
    await settle();
    server.down = true;
    expect(shown(await start())).toEqual({ c1: ["d1", "used"] });
});

test("a draft for a chat of another team is not written into this team's data", async () => {
    const { server, store, start } = await setup([
        row("d1"),
        row("d2", "elsewhere"),
        row("d3", "elsewhere", "m1"),
    ]);
    (await start()).use("c1");
    await settle();
    expect(await store.mark("chat.app_drafts")).not.toMatch(/d2|d3/);
    server.down = true;
    expect(shown(await start())).toEqual({ c1: ["d1", "used"] });
});

test("one in a field is kept whatever the list of chats says, so it is not offered again", async () => {
    const { server, store, start } = await setup([row("d1", "elsewhere")]);
    (await start()).use("elsewhere");
    await settle();
    server.down = true;
    expect((await start()).take("elsewhere")).toBe("d1");
    // As an earlier version of the app kept it, without its chat.
    const kept = (chat?: string) => ({
        ...{ id: "d2", field: "c1", body: [line("x")], at: 0 },
        chat,
    });
    await store.setMark("chat.app_drafts", JSON.stringify({ drafts: [kept()], used: {} }));
    server.down = false;
    server.rows = [row("d2")];
    await start();
    await settle();
    expect(await store.mark("chat.app_drafts")).toContain('"chat":"c1"');
});

test("an emptied field offers it again, and a newer one takes its place", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.use("c1");
    drafts.release("c1");
    expect(shown(drafts)).toEqual({ c1: ["d1", "waiting"] });
    drafts.use("c1");
    server.rows = [row("d2")];
    await drafts.refresh();
    expect(shown(drafts)).toEqual({ c1: ["d2", "waiting"] });
    // The text of the first is still in the field: it is not sent as the second one.
    expect(drafts.take("c1")).toBeUndefined();
});

test("only a draft that was put in the field goes with what is sent", async () => {
    const { start } = await setup();
    const drafts = await start();
    expect(drafts.take("c1")).toBeUndefined();
    expect(shown(drafts)).toEqual({ c1: ["d1", "waiting"] });
});

test("a sent one is not offered while it waits, nor after it", async () => {
    const { store, server, start, write } = await setup();
    const drafts = await start();
    drafts.use("c1");
    expect(drafts.take("c1")).toBe("d1");
    // The field is emptied in the same moment, which must not offer it again.
    drafts.release("c1");
    expect(shown(drafts)).toEqual({});
    await write("d1");
    await drafts.taken("d1");
    expect(shown(drafts)).toEqual({});
    // Also not after the app was closed.
    expect(shown(await start())).toEqual({});
    server.rows = [];
    await store.confirm(
        { id: "m1", channelId: "c1", seq: 1, tsSent: "2026-12-26" } as never,
        "u1"
    );
    await settle();
    expect(shown(drafts)).toEqual({});
});

test("a message that was sent before it was looked for counts as sent", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.use("c1");
    drafts.take("c1");
    server.rows = [];
    await drafts.taken("d1");
    await settle();
    expect(shown(drafts)).toEqual({});
});

test("a waiting message that is deleted gives its draft back, as the server still has it", async () => {
    const { store, start, write } = await setup();
    const drafts = await start();
    drafts.use("c1");
    drafts.take("c1");
    await write("d1");
    await drafts.taken("d1");
    await store.removeUnsent("u1");
    await settle();
    await settle();
    expect(shown(drafts)).toEqual({ c1: ["d1", "waiting"] });
});

test("a text that came back into the field is still the draft's", async () => {
    const { store, start, write } = await setup();
    const drafts = await start();
    drafts.use("c1");
    drafts.take("c1");
    await write("d1");
    await drafts.taken("d1");
    drafts.giveBack("c1", "d1");
    await store.removeUnsent("u1");
    await settle();
    expect(shown(drafts)).toEqual({ c1: ["d1", "used"] });
    expect(drafts.take("c1")).toBe("d1");
});

test("a discarded one can be taken back, and only then the server is told", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.discard("c1");
    expect(shown(drafts)).toEqual({ c1: ["d1", "discarded"] });
    drafts.undo("c1");
    jest.advanceTimersByTime(10_000);
    expect(shown(drafts)).toEqual({ c1: ["d1", "waiting"] });
    expect(server.erased).toEqual([]);

    drafts.discard("c1");
    jest.advanceTimersByTime(5_000);
    await settle();
    expect(server.erased).toEqual(["d1"]);
    expect(shown(drafts)).toEqual({});
});

test("one that could not be erased is shown again", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.discard("c1");
    server.down = true;
    jest.advanceTimersByTime(5_000);
    await settle();
    expect(shown(drafts)).toEqual({ c1: ["d1", "waiting"] });
});

test("a list from before it was erased does not bring it back", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.discard("c1");
    let answer = () => {};
    server.beforeAnswer = () =>
        new Promise((resolve) => {
            answer = resolve;
            server.beforeAnswer = async () => {};
        });
    const asked = drafts.refresh();
    await settle();
    jest.advanceTimersByTime(5_000);
    answer();
    await asked;
    expect(shown(drafts)).toEqual({});
});

test("closed before the time to take it back is over, nothing is erased", async () => {
    const { server, start } = await setup();
    const drafts = await start();
    drafts.discard("c1");
    drafts.stop();
    jest.advanceTimersByTime(10_000);
    expect(server.erased).toEqual([]);
    expect(shown(await start())).toEqual({ c1: ["d1", "waiting"] });
});

describe("the words of a draft", () => {
    const table = block("table", {
        type: "tableContent",
        rows: [
            { cells: [[text("Size")], [text("Price")]] },
            { cells: [[text("A2")], [text("48")]] },
        ],
    });
    const link = {
        type: "link",
        href: "https://example.com/a",
        content: [text("our site")],
    };

    test("say where a link goes, what is in a table and what a picture is", () => {
        const body = [
            block("paragraph", [text("See "), link]),
            block("bulletListItem", [text("one")], {
                children: [block("bulletListItem", [text("inner")])],
            }),
            block("checkListItem", [text("done")], { props: { checked: true } }),
            table,
            block("image", undefined, { props: { url: "https://example.com/p.png", name: "p" } }),
        ];
        expect(draftLines(body, refs)).toBe(
            [
                "See our site (https://example.com/a)",
                "• one",
                "  • inner",
                "☑ done",
                "Size | Price",
                "A2 | 48",
                "p https://example.com/p.png",
            ].join("\n")
        );
    });

    test("come into the field as they are, with formatting, links and names", () => {
        const body = [
            block("heading", [text("Plan")], { props: { level: 2 } }),
            block("paragraph", [
                text("Ask ", { bold: true }),
                { type: "mention", props: { userId: "u7", userName: "Noor Haddad" } },
                text(" or read "),
                link,
            ]),
        ];
        const { text: field, whole } = draftForField(body, refs);
        expect(whole).toBe(true);
        expect(sameBody(compose(field)!.body, body)).toBe(true);
        // A name keeps whom it means, also of someone who is not in the chat.
        const noor = { type: "mention", props: { userId: "u7", userName: "Noor Haddad" } };
        const named = [block("paragraph", [noor, text(" knows")])];
        const kept = draftForField(named, refs).text;
        expect(kept.startsWith(RICH)).toBe(true);
        expect(sameBody(htmlToBlocks(kept.slice(RICH.length)), named)).toBe(true);
        expect(draftForField([line("Plain words")], refs)).toEqual({
            text: "Plain words",
            whole: true,
        });
    });

    test("of a table are sent as the lines that were read", () => {
        const body = [line("Prices:"), table];
        const { text: field, whole } = draftForField(body, refs);
        expect(whole).toBe(false);
        expect(field).toBe(draftLines(body, refs));
        expect(compose(field)!.body).toHaveLength(3);
    });

    test("stand under what was typed", () => {
        const { text: field } = draftForField([line("From the app")], refs);
        expect(joinDrafts("Mine", field, refs)).toBe("Mine\nFrom the app");
    });
});
