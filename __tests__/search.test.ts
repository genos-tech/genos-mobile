/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import type { Chat } from "@shared/chats";
import type { Message } from "@shared/messages";
import {
    createSearch,
    excerpt,
    findChats,
    fits,
    type Hit,
    MOST_HITS,
    searchText,
    type SearchOptions,
    wordsOf,
} from "@shared/search";

import { nodeDatabase } from "./helpers/node-database";

const refs = { note: "note", chat: "chat", project: "project" };
const START = Date.UTC(2026, 0, 1);
const said = (text: string) => ({
    body: text.split("\n").map((line) => ({
        type: "paragraph",
        content: [{ type: "text", text: line, styles: {} }],
    })),
    // Only the first line, as the server and the app keep it.
    bodyText: text.split("\n")[0]!,
});
const message = (n: number, text: string, over: Partial<Message> = {}): Message => {
    const sent = new Date(START + n * 60_000).toISOString();
    return {
        id: `m${String(n).padStart(5, "0")}`,
        channelId: "c1",
        seq: n,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben Okafor" },
        ...said(text),
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const chat = (id: string, over: Partial<Chat> = {}): Chat => ({
    id,
    kind: 2,
    title: `Chat ${id}`,
    unreadCount: 0,
    latestMessage: null,
    tsCreated: message(0, "").tsSent,
    ...over,
});
const reply = (n: number, root: string, text: string, over: Partial<Message> = {}) =>
    message(n, text, { isThreadReply: true, threadRootId: root, ...over });

const words = (hit: Hit) => hit.parts.map((part) => part.text).join("");
const marked = (hit: Hit) => hit.parts.flatMap((part) => (part.found ? part.text : []));

describe("words", () => {
    test("another case or width is the same word, and every word has to be there", () => {
        expect(fits("The Card READER works", wordsOf("reader card"))).toBe(true);
        expect(fits("The card works", wordsOf("reader card"))).toBe(false);
        expect(fits("ＫＩＯＳＫ２の案内", wordsOf("kiosk2"))).toBe(true);
        expect(fits("ｶﾞｲﾄﾞを読む", wordsOf("ガイド"))).toBe(true);
        expect(wordsOf("  印刷　会社 印刷 ")).toEqual(["印刷", "会社"]);
    });

    test("a line starts a little before the word, and marks it as it is written", () => {
        const long = `${"before ".repeat(20)}the Card is ${"after ".repeat(60)}`;
        const parts = excerpt(long, ["card"])!;
        const line = parts.map((part) => part.text).join("");
        expect(line.startsWith("… before")).toBe(true);
        expect(line.endsWith(" …")).toBe(true);
        expect(line.indexOf("Card")).toBeLessThan(40);
        expect(parts.filter((part) => part.found)).toEqual([{ text: "Card", found: true }]);
        expect(excerpt("nothing", ["card"])).toBeNull();
    });

    test("a character is never cut in two, and overlapping words are marked once", () => {
        const faces = "😀".repeat(200);
        const line = excerpt(`${faces}カード${faces}`, ["カード"])!
            .map((part) => part.text)
            .join("");
        expect(line.isWellFormed()).toBe(true);
        expect(excerpt("abcd", ["abc", "bcd"])!.map((p) => p.text)).toEqual(["abc", "d"]);
    });

    test("the words of a message: every line, tables, code and the names of files", () => {
        const body = [
            { type: "paragraph", content: [{ type: "text", text: "one" }] },
            { type: "codeBlock", content: "two()" },
            { type: "image", props: { url: "https://x.test/secret", name: "three.png" } },
            { type: "table", content: { rows: [{ cells: ["four", "five"] }] } },
        ];
        const all = searchText(message(1, "", { body }), refs);
        for (const word of ["one", "two()", "three.png", "four five"]) expect(all).toContain(word);
        expect(all).not.toContain("secret");
        expect(searchText(message(1, "", { body: [], bodyText: "A task" }), refs)).toBe("A task");
    });

    test("chats are found by the name the person sees", () => {
        const chats = [
            chat("a", { title: "Kiosk launch" }),
            chat("b", { kind: 1, title: "", dmPartner: { userId: "me", userName: "Mika Lund" } }),
        ];
        const names = { self: "{name} (you)", unnamed: "Chat" };
        const found = (query: string) => findChats(chats, query, "me", names).map((c) => c.id);
        expect(found("LAUNCH kiosk")).toEqual(["a"]);
        expect(found("you")).toEqual(["b"]);
        expect(found(" ")).toEqual([]);
    });
});

const open: { close(): void }[] = [];
afterEach(() => {
    open.splice(0).forEach((one) => one.close());
    jest.useRealTimers();
});

interface Server {
    answer: () => unknown;
    asked: Record<string, unknown>[];
    older: Message[][];
}

async function setup(messages: Message[], over: Partial<SearchOptions> = {}, more = false) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    await store.putChats([chat("c1"), chat("c2")], []);
    for (const id of new Set(messages.map((m) => m.channelId))) {
        const mine = messages.filter((m) => m.channelId === id);
        await store.applyDelta(id, "main", {
            server_time: message(9e4, "").tsSent,
            ...(more && { force_full_reload: true }),
            data: { messages: mine.filter((m) => !m.isThreadReply) },
        });
        await store.applyDelta(id, "threads", {
            server_time: message(9e4, "").tsSent,
            data: { messages: mine.filter((m) => m.isThreadReply) },
        });
    }
    const server: Server = { answer: () => ({ results: [] }), asked: [], older: [] };
    const api = {
        post: async (_: string, body: Record<string, unknown>) => {
            server.asked.push(body);
            return server.answer();
        },
        get: async () => {
            const page = server.older.shift();
            if (!page) throw new ApiError("offline");
            return { messages: page, hasMore: server.older.length > 0 };
        },
    } as unknown as Api;
    const errors: unknown[] = [];
    const search = createSearch({
        store,
        api,
        teamId: "t1",
        refs,
        onError: (error) => errors.push(error),
        ...over,
    });
    open.push(search);
    const ask = async (typed: string) => {
        search.ask(typed);
        await until(() => search.get().read && search.get().server !== "asking");
        return search.get();
    };
    return { store, server, search, ask, errors };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(done: () => boolean) {
    for (let i = 0; i < 400 && !done(); i += 1) await wait(10);
    expect(done()).toBe(true);
}
const result = (over: Record<string, unknown> = {}) => ({
    chat_id: "c1",
    thread_id: null,
    message_id: "s1",
    title: "Kiosk launch",
    snippet: "about the printers",
    updated_at: message(3, "").tsSent,
    matched_terms: ["printer"],
    ...over,
});

test("the device: newest first, in every chat of the list, with replies and later lines", async () => {
    const { ask, search } = await setup(
        [
            message(1, "First line\nthen the Printer"),
            message(2, "a printer", { channelId: "c2" }),
            message(3, "a printer", { channelId: "not-in-the-list" }),
            message(4, "a printer that was deleted", { deletedAt: "2026-01-02" }),
            message(5, "nothing"),
            reply(6, "m00005", "ask the printer company"),
            message(7, "Task printer closed", {
                sender: null,
                metadata: { systemNotice: "task_closed" },
            }),
        ],
        { api: null }
    );
    const { hits, server } = await ask(" printer ");
    expect(hits.map((hit) => hit.messageId)).toEqual(["m00006", "m00002", "m00001"]);
    expect(hits[0]).toMatchObject({ rootId: "m00005", taskId: null, sender: { userId: "ben" } });
    expect(marked(hits[2]!)).toEqual(["Printer"]);
    expect(server).toBe("none");
    search.ask("");
    expect(search.get()).toMatchObject({ query: "", hits: [] });
});

test("an address or a field of the format is not a word of the message", async () => {
    const { ask } = await setup(
        [
            message(1, "hello"),
            message(2, "the type of paper"),
            message(3, "", {
                body: [{ type: "image", props: { url: "https://x.test/type/a.png" } }],
            }),
        ],
        { api: null }
    );
    expect((await ask("type")).hits.map((hit) => hit.messageId)).toEqual(["m00002"]);
});

test.each([
    ["100%", "it is 100% done", "it is 100 done"],
    ["a_b", "file a_b", "file axb"],
    ['say "hi"', 'they say "hi"', "they say hi"],
    ["c:\\temp!", "in c:\\temp!", "in c:/temp"],
    ["élan", "ÉLAN", "elan"],
    ["２８", "28文字", "29文字"],
    ["28", "２８文字", "２９文字"],
])("%s is found as it is written", async (query, there, other) => {
    const { ask } = await setup([message(1, there), message(2, other)], { api: null });
    expect((await ask(query)).hits.map((hit) => hit.messageId)).toEqual(["m00001"]);
});

test.each([
    ["デモ", "デモ.pdf".normalize("NFD")],
    ["デモ", "ﾃﾞﾓの日"],
    ["é", "cafe\u0301"],
])("%s is found in another form of the same letters", async (query, there) => {
    const { ask } = await setup([message(1, there), message(2, "other")], { api: null });
    expect((await ask(query)).hits.map((hit) => hit.messageId)).toEqual(["m00001"]);
});

test("what is read in one piece is found, however it is stored", async () => {
    const run = (text: string, styles = {}) => ({ type: "text", text, styles });
    const body = [
        { type: "paragraph", content: [run("Hello")] },
        {
            type: "paragraph",
            content: [
                { type: "mention", props: { userId: "k", userName: "Kim" } },
                run(" the "),
                run("print", { bold: true }),
                run("er of "),
                { type: "hashTask", props: { displayId: "PRJ-12", title: "Paper" } },
            ],
        },
    ];
    const { ask, store } = await setup([message(1, "", { body, bodyText: "Hello" })], {
        api: null,
    });
    for (const query of ["@kim", "printer", "#prj-12", "kim paper"]) {
        expect((await ask(query)).hits).toHaveLength(1);
    }
    // Its new words count, and the old ones do not any more.
    const later = { tsUpdated: message(9, "").tsSent };
    await store.save(message(1, "changed", later));
    expect((await ask("printer")).hits).toHaveLength(0);
    expect((await ask("changed")).hits).toHaveLength(1);
});

test("someone who is blocked is not found on the device either", async () => {
    const { ask } = await setup([message(1, "printer", { fromBlocked: true })], { api: null });
    expect((await ask("printer")).hits).toEqual([]);
});

test("someone blocked on this device is not found, also without the server's mark", async () => {
    const { ask } = await setup([message(1, "printer")], {
        api: null,
        blocked: () => new Set([(message(1, "").sender as { userId: string }).userId]),
    });
    expect((await ask("printer")).hits).toEqual([]);
});

test("the search inside one chat leaves a blocked person out, also later", async () => {
    const blocked = new Set<string>();
    const { ask } = await setup([message(1, "printer")], {
        api: null,
        channelId: "c1",
        blocked: () => blocked,
    });
    expect((await ask("printer")).hits).toHaveLength(1);
    blocked.add((message(1, "").sender as { userId: string }).userId);
    expect((await ask("print")).hits).toEqual([]);
});

test("a server that could not look everywhere says so", async () => {
    const { ask, server } = await setup([]);
    server.answer = () => ({ results: [], degraded: true });
    expect(await ask("printer")).toMatchObject({ server: "short", hits: [] });
});

test("a device that cannot be read is not one that has nothing", async () => {
    const { ask, search, store, errors } = await setup([message(1, "printer")]);
    const find = jest.spyOn(store, "find").mockRejectedValueOnce(new Error("busy"));
    expect(await ask("printer")).toMatchObject({ broken: true, hits: [], older: "end" });
    expect(errors).toHaveLength(1);
    find.mockRestore();
    search.again();
    await until(() => search.get().read && search.get().server === "done");
    expect(search.get()).toMatchObject({ broken: false, hits: [{ key: "m00001" }] });
});

test("a comment of a task leads to the task", async () => {
    const { ask } = await setup(
        [
            message(1, "", { body: [], bodyText: "Order paper", taskId: 57 }),
            reply(2, "m00001", "paper is late"),
        ],
        { api: null }
    );
    const { hits } = await ask("paper");
    expect(hits.map((hit) => hit.taskId)).toEqual(["57", null]);
});

test("the server's finds come after those of the device, each message once", async () => {
    const { ask, server } = await setup([
        message(1, "my printer"),
        message(2, "we print a lot"),
        message(3, "printed once", { deletedAt: "2026-01-02" }),
    ]);
    server.answer = () => ({
        results: [
            result({ message_id: "m00001" }),
            result({ message_id: "m00002", matched_terms: ["print"] }),
            result({ message_id: "m00003" }),
            result(),
            result({ message_id: "s2", fromBlocked: true }),
            result({ message_id: null, thread_id: "root" }),
        ],
    });
    const { hits, server: said } = await ask("printer");
    expect(said).toBe("done");
    expect(hits.map((hit) => hit.key)).toEqual(["m00001", "m00002", "s1", "c1/root"]);
    // The device knows who wrote it. The server also knows other forms of a word.
    expect(hits[1]).toMatchObject({ sender: { name: "Ben Okafor" } });
    expect(marked(hits[1]!)).toEqual(["print"]);
    // The server only knows when it was last changed, which is not when it was written.
    expect(hits[2]).toMatchObject({ sender: null, title: "Kiosk launch", rootId: null, at: 0 });
    expect(words(hits[2]!)).toBe("about the printers");
    // No AI is asked for it.
    expect(server.asked).toEqual([
        expect.objectContaining({ query: "printer", team_id: "t1", use_vector: false }),
    ]);
});

test("a thread the device has a find in is not shown again without a message", async () => {
    const { ask, server } = await setup([message(1, "hi"), reply(2, "m00001", "the printer")]);
    server.answer = () => ({ results: [result({ message_id: null, thread_id: "m00001" })] });
    expect((await ask("printer")).hits.map((hit) => hit.key)).toEqual(["m00002"]);
});

test("while someone types, only the last words are asked, and nothing blinks away", async () => {
    const { search, server } = await setup([message(1, "printer"), message(2, "print")]);
    search.ask("print");
    await until(() => search.get().read);
    expect(search.get().hits).toHaveLength(2);
    search.ask("printe");
    expect(search.get()).toMatchObject({ read: false, server: "asking" });
    expect(search.get().hits).toHaveLength(2);
    search.ask("printer");
    await until(() => search.get().read && search.get().server === "done");
    expect(search.get().hits).toHaveLength(1);
    expect(server.asked.map((body) => body.query)).toEqual(["printer"]);
});

test("a late answer to an older question is left alone", async () => {
    const { search, server, ask } = await setup([message(1, "paper")]);
    let late = (_: unknown) => {};
    server.answer = () => new Promise((resolve) => (late = resolve));
    search.ask("printer");
    await until(() => server.asked.length === 1);
    server.answer = () => ({ results: [] });
    await ask("paper");
    late({ results: [result()] });
    await wait(20);
    expect(search.get().hits.map((hit) => hit.key)).toEqual(["m00001"]);
});

test.each([
    ["offline", new ApiError("offline")],
    ["failed", new ApiError("server", 503)],
])("without the server, what the device has is shown: %s", async (state, error) => {
    const { search, server, ask } = await setup([message(1, "printer")]);
    server.answer = () => {
        throw error;
    };
    expect(await ask("printer")).toMatchObject({ server: state, hits: [{ key: "m00001" }] });
    server.answer = () => ({ results: [result()], indexing: true });
    search.again();
    await until(() => search.get().read && search.get().server === "partly");
    expect(search.get().hits.map((hit) => hit.key)).toEqual(["m00001", "s1"]);
});

test("in one chat: only its messages, and older ones on request until one fits", async () => {
    const { ask, search, server } = await setup(
        [message(50, "printer now"), message(51, "printer", { channelId: "c2" })],
        { channelId: "c1" },
        true
    );
    server.answer = () => ({ results: [result({ chat_id: "c2" })] });
    expect(await ask("printer")).toMatchObject({
        hits: [{ key: "m00050" }],
        older: "more",
        back: Date.parse(message(50, "").tsSent),
    });
    server.older = [[message(40, "no")], [message(30, "a printer")], [message(20, "printer")]];
    await search.searchOlder();
    expect(search.get()).toMatchObject({ hits: [{ key: "m00050" }, { key: "m00030" }] });
    expect(search.get()).toMatchObject({
        older: "more",
        back: Date.parse(message(30, "").tsSent),
    });
    await search.searchOlder();
    expect(search.get()).toMatchObject({ older: "end" });
    expect(search.get().hits).toHaveLength(3);
});

test("older messages that cannot be fetched can be tried again", async () => {
    const { ask, search, server } = await setup([message(50, "x")], { channelId: "c1" }, true);
    await ask("printer");
    await search.searchOlder();
    expect(search.get().older).toBe("failed");
    server.older = [[message(40, "printer")]];
    await search.searchOlder();
    expect(search.get()).toMatchObject({ older: "end", hits: [{ key: "m00040" }] });
});

test("a word in very many messages: the newest ones, and quickly", async () => {
    const many = Array.from({ length: 20_000 }, (_, i) =>
        message(i, `Text ${i} of the project`, { sender: { userId: "ben", userName: "Ben" } })
    );
    const { ask, store } = await setup(many, { api: null });
    const all = await ask("project");
    expect(all.hits).toHaveLength(MOST_HITS);
    expect(all.hits[0]!.messageId).toBe("m19999");
    const began = performance.now();
    await store.find(["19 of"], { before: null, limit: 200 });
    // Every message is looked at: about 0.05 seconds here, with room for a busy machine.
    expect(performance.now() - began).toBeLessThan(2_000);
});

/** A row as genos-api gives it with one result for each message. */
const found = (n: number, over: Record<string, unknown> = {}) => ({
    ...result({ message_id: message(n, "").id, snippet: `printer ${n}` }),
    is_thread_reply: false,
    sender_id: "kim",
    sender_name: "Kim Sato",
    sent_at: message(n, "").tsSent,
    ...over,
});
const perMessage = (rows: unknown[], hasMore = false) => ({
    results: rows,
    per_message: true,
    has_more: hasMore,
});

test("in one chat the server searches all of it, one result for each message", async () => {
    const { ask, search, server, store } = await setup(
        [message(50, "printer now")],
        { channelId: "c1" },
        true
    );
    server.answer = () => perMessage([found(50), found(7), found(3, { sender_id: null })]);
    const state = await ask("printer");
    expect(server.asked).toEqual([
        expect.objectContaining({ chat_id: "c1", per_message: true, limit: MOST_HITS }),
    ]);
    expect(state.hits.map((hit) => hit.messageId)).toEqual(["m00050", "m00007", "m00003"]);
    // Who wrote it and when, for a message this phone does not have.
    expect(state.hits[1]).toMatchObject({
        sender: { userId: "kim", name: "Kim Sato" },
        at: Date.parse(message(7, "").tsSent),
        rootId: null,
    });
    expect(state.hits[2]).toMatchObject({ sender: null });
    expect(marked(state.hits[1]!)).toEqual(["printer"]);
    // Nothing left to fetch and search on the phone.
    expect(state).toMatchObject({ older: "end", back: null, more: false });
    const oldest = jest.spyOn(store, "oldest");
    await search.searchOlder();
    expect(oldest).not.toHaveBeenCalled();
});

test("all chats: a reply opens its thread, and a task's comment its task", async () => {
    const { ask, server } = await setup([
        message(1, "", { body: [], bodyText: "Order paper", taskId: 57 }),
    ]);
    server.answer = () =>
        perMessage([found(9, { is_thread_reply: true, thread_id: "m00001" })], true);
    const state = await ask("printer");
    expect(server.asked[0]).toMatchObject({ per_message: true });
    expect(server.asked[0]).not.toHaveProperty("chat_id");
    expect(state.hits).toMatchObject([{ rootId: "m00001", taskId: "57", messageId: "m00009" }]);
    expect(state.more).toBe(true);
});

test("the first message of a thread is not a reply of it", async () => {
    const { ask, server } = await setup([]);
    server.answer = () => perMessage([found(9, { thread_id: message(9, "").id })]);
    expect((await ask("printer")).hits[0]).toMatchObject({ rootId: null });
});

test("in one chat, without the server, older messages can still be searched", async () => {
    const { ask, search, server } = await setup([message(50, "x")], { channelId: "c1" }, true);
    server.answer = () => {
        throw new ApiError("server", 503);
    };
    expect(await ask("printer")).toMatchObject({ server: "failed", older: "more" });
    server.answer = () => perMessage([found(7)]);
    search.again();
    await until(() => search.get().server === "done");
    expect(search.get()).toMatchObject({ older: "end", hits: [{ messageId: "m00007" }] });
});
