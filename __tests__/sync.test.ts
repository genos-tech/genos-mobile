/** @jest-environment node */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError, createApi } from "@shared/api";
import type { Chat } from "@shared/chats";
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

const failure = (status: string) => ({
    ok: false,
    code: "BACKEND_ERROR",
    message: `${status}: Server error.`,
});

/** As genos-sockets marks it: whether the API itself wrote the answer. */
const marked = (status: string, api_refusal: boolean) => ({ ...failure(status), api_refusal });

const syncs: ReturnType<typeof createSync>[] = [];
/** Lets everything that is not waiting for a timer run to its end. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => jest.useFakeTimers({ doNotFake: ["setImmediate"] }));
afterEach(() => {
    syncs.splice(0).forEach((sync) => sync.stop());
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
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
        put: async <T>() => ({}) as T,
        delete: async () => {},
    };
    /** A server that keeps one message for one correlation id. */
    const server = new Map<string, Message>();
    const link = { up: true, loseAnswer: false, refuse: "" };
    /** What the server answers instead, for one message text. */
    const answered = new Map<string, unknown>();
    const send = async (_: string, payload: unknown) => {
        const { correlation_id: id, body_text: text } = payload as Record<string, string>;
        log.push(`send ${text}`);
        if (!link.up) return null;
        if (answered.has(text!)) return answered.get(text!);
        if (link.refuse) return { ok: false, code: link.refuse };
        if (!server.has(id!)) server.set(id!, message(`m${server.size + 1}`, { bodyText: text }));
        return link.loseAnswer ? null : { ok: true, data: server.get(id!) };
    };
    let ids = 0;
    const errors: unknown[] = [];
    /** The chats on the screen and the list's order, as the app would name them. */
    const first: string[] = [];
    /** Chats of the person's other teams. */
    const away = new Set<string>();
    /** The chats that were reported as complete, and how much had been asked by then. */
    const complete: [string, number][] = [];
    const sync = createSync({
        store,
        api,
        send,
        userId: "me",
        newId: () => `id-${++ids}`,
        now: () => ids,
        first: () => first,
        here: (channelId) => !away.has(channelId),
        onOwn: (own) => log.push(`own ${own.id}`),
        onCaughtUp: (channelId) => complete.push([channelId, log.length]),
        onError: (error) => errors.push(error),
    });
    syncs.push(sync);
    const write = (text: string, channelId = "c1") =>
        sync.write({ channelId, parentId: null, body: [], bodyText: text });
    const shown = async () => (await store.messages("c1")).map((m) => m.bodyText);
    const waiting = async () => (await store.unsent()).map((u) => [u.bodyText, u.failed]);
    const sends = () =>
        log.filter((line) => line.startsWith("send ")).map((line) => line.slice(5));
    /** Every fetch is answered like this, through the real API client. */
    const refuse = (status: number, body: () => unknown) => {
        api.get = createApi({
            base: "https://api.example.com",
            send: async () => ({ status, json: async () => body() }),
            token: async () => "a",
        }).get;
    };
    return {
        db,
        store,
        sync,
        api,
        answers,
        asked,
        log,
        server,
        link,
        answered,
        errors,
        first,
        away,
        complete,
        write,
        shown,
        waiting,
        sends,
        refuse,
    };
}

test("running the migrations again changes nothing", async () => {
    const { db } = await setup();
    await migrate(db);
});

test("the tables of an older version get what is new, and keep what is in them", async () => {
    const { db } = await setup();
    const store = createStore(db);
    await store.setDraft("c1", "half a thought");
    await store.putChats([{ id: "c1" } as Chat], []);
    const many = Array.from({ length: 501 }, (_, i) =>
        message(`m${i}`, { bodyText: `Text ${i}` })
    );
    await store.applyDelta("c1", "main", delta(many) as Delta);
    // As the versions before quick capture, before the inbox, before tasks and before search left
    // them.
    for (const [version, gone] of [
        [4, ["capture", "inbox", "inbox_waiting", "task_page"]],
        [5, ["inbox", "inbox_waiting", "task_page"]],
        [6, ["task_page"]],
        [7, []],
    ] as const) {
        for (const table of gone) await db.run(`DROP TABLE ${table}`);
        await db.run("ALTER TABLE message DROP COLUMN words");
        await db.run(`PRAGMA user_version = ${version}`);
        await migrate(db);
        expect(await store.captured()).toEqual([]);
        expect(await store.waiting()).toEqual([]);
        expect(await store.taskPage("mine")).toBeNull();
        expect((await store.drafts()).c1).toBe("half a thought");
        // The messages that were there can be searched.
        const found = await store.find(["text"], { before: null, limit: 1_000 });
        expect(found).toHaveLength(501);
    }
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

test("the device knows after how many days the plan hides messages, and forgets it with the chat", async () => {
    const { store, sync, answers } = await setup();
    const hidden = () => store.mark("chat-history:c1");
    answers.main = delta([message("m1")], { retention: { days: 90, truncated: true } });
    await sync.catchUp("c1");
    expect(await hidden()).toBe("90");
    // Another plan, or nothing that old.
    answers.main = delta([], { retention: { days: 90, truncated: false } });
    await sync.catchUp("c1");
    expect(await hidden()).toBe("");
    answers.main = delta([], { retention: { days: 90, truncated: true } });
    await sync.catchUp("c1");
    await store.forget("c1");
    expect(await hidden()).toBeNull();
});

/** A copy of chat c1 with one message, and one written here that has not gone out. */
test("one's own message is reported once the server has it, not before", async () => {
    const { sync, link, log, write } = await setup();
    link.up = false;
    await write("one");
    expect(log).toEqual(["send one"]);
    link.up = true;
    await sync.flush();
    expect(log).toEqual(["send one", "send one", "own m1"]);
});

test("also when only the live event tells of it, and not for others' messages", async () => {
    const { sync, link, log, write } = await setup();
    link.loseAnswer = true;
    await write("one");
    log.length = 0;
    const event = (id: string, userId: string) => ({ ...message(id), sender: { userId } });
    await sync.onEvent("message.created", { ...event("m1", "me"), correlation_id: "id-1" });
    await sync.onEvent("message.created", event("m2", "ben"));
    await sync.onEvent("message.updated", event("m1", "me"));
    expect(log.filter((line) => line.startsWith("own "))).toEqual(["own m1"]);
});

test("a chat is reported as complete after its main timeline and its threads", async () => {
    const { sync, complete, refuse } = await setup();
    await sync.catchUp("c1");
    expect(complete).toEqual([["c1", 2]]);
    refuse(500, () => ({}));
    await sync.catchUp("c1");
    expect(complete).toHaveLength(1);
});

async function withUnsent() {
    const all = await setup();
    all.answers.main = delta([message("m1")]);
    await all.sync.catchUp("c1");
    all.link.up = false;
    await all.write("typed here");
    all.link.up = true;
    return all;
}

const page = () => {
    throw new SyntaxError("Unexpected token < in JSON");
};

test.each([
    ["an HTML page", 403, page],
    ["an empty body", 403, page],
    ["an HTML page", 404, page],
    ["JSON null", 404, () => null],
    ["a platform's JSON", 404, () => ({ status: "error", message: "Application not found" })],
    ["a refusal of the address", 403, () => ({ detail: "Not here.", code: "edge_required" })],
])("%s with a %s removes nothing and is reported", async (_, status, body) => {
    const { sync, errors, refuse, shown, waiting } = await withUnsent();
    refuse(status, body);
    await sync.catchUp("c1");
    expect(await shown()).toEqual(["m1"]);
    expect(await waiting()).toEqual([["typed here", false]]);
    expect(errors).toEqual([expect.objectContaining({ name: "ApiError", status })]);
    expect((errors[0] as Error).message).toMatch(/^API call failed: (forbidden|not-found)$/);
});

test.each([403, 404])(
    "the API's own %s removes the chat's copy and keeps what was not sent, as failed",
    async (status) => {
        const { store, sync, errors, sends, refuse, shown, waiting } = await withUnsent();
        refuse(status, () => ({ detail: "Channel not found." }));
        await sync.catchUp("c1");
        expect(await shown()).toEqual([]);
        expect(await store.cursor("c1", "main")).toBeNull();
        expect(await waiting()).toEqual([["typed here", true]]);
        expect(errors).toEqual([]);
        // The removed chat is not asked about again, and its text is not sent.
        expect(await store.channels()).toEqual([]);
        const before = sends().length;
        await sync.flush();
        expect(sends()).toHaveLength(before);
    }
);

test.each([
    ["channel.member_removed", { channelId: "c1", userId: "me" }],
    ["membership.removed", { channels: [{ kind: 3, id: "c1" }] }],
])("%s keeps what was not sent", async (name, payload) => {
    const { sync, shown, waiting } = await withUnsent();
    await sync.onEvent(name, payload);
    expect(await shown()).toEqual([]);
    expect(await waiting()).toEqual([["typed here", true]]);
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

test("an answer from a notification is taken in once, under its own id", async () => {
    const { sync, store, server, link } = await setup();
    const answer = {
        channelId: "c1",
        parentId: "root",
        body: [],
        bodyText: "Yes",
        correlationId: "from-notification",
        createdAt: 5,
    };
    link.up = false;
    await sync.adopt(answer);
    await sync.adopt(answer);
    expect(await store.unsent()).toEqual([{ ...answer, failed: false }]);
    link.up = true;
    await sync.flush();
    expect([...server.keys()]).toEqual(["from-notification"]);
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
    expect(await store.drafts()).toEqual({ c1: "half a sentence" });
    await store.setDraft("c1", "");
    expect(await store.drafts()).toEqual({});
});

test.each([
    ["no answer", null],
    ["a 401", failure("401")],
    ["a 408", failure("408")],
    ["a 429", failure("429")],
    ["a missing token", { ok: false, code: "UNAUTHENTICATED" }],
])("%s stops every chat", async (_, answer) => {
    const { write, answered, sends, waiting } = await setup();
    answered.set("a1", answer);
    await write("a1");
    await write("b1", "c2");
    expect(sends()).toEqual(["a1", "a1"]);
    expect(await waiting()).toEqual([
        ["a1", false],
        ["b1", false],
    ]);
    expect(jest.getTimerCount()).toBe(0);
});

test.each([
    ["a 500", failure("500")],
    ["a 503", failure("503")],
    ["the API out of reach", { ok: false, code: "BACKEND_ERROR", message: "Network error: x" }],
    ["a crash of the handler", { ok: false, code: "INTERNAL" }],
    ["a 403 the API did not write", marked("403", false)],
    ["a 404 the API did not write", marked("404", false)],
])("%s for one message holds back its own chat only, in order", async (_, answer) => {
    const { sync, link, answered, sends, waiting, write } = await setup();
    link.up = false;
    await write("a1");
    await write("a2");
    await write("b1", "c2");
    await write("b2", "c2");
    link.up = true;
    answered.set("a1", answer);
    const before = sends().length;
    await sync.flush();
    expect(sends().slice(before)).toEqual(["a1", "b1", "b2"]);
    expect(await waiting()).toEqual([
        ["a1", false],
        ["a2", false],
    ]);
    answered.clear();
    await sync.flush();
    expect(sends().slice(before + 3)).toEqual(["a1", "a2"]);
    expect(await waiting()).toEqual([]);
});

test.each([
    // From a genos-sockets that does not mark its answers.
    ["409", failure("409"), true],
    ["403", failure("403"), true],
    ["404", failure("404"), true],
    ["500", failure("500"), false],
    // Marked: only the API's own refusal is final.
    ["403, the API's own", marked("403", true), true],
    ["404, the API's own", marked("404", true), true],
    ["403, not the API's", marked("403", false), false],
    ["404, not the API's", marked("404", false), false],
    // The mark is read on a 403 and a 404 only.
    ["400, not the API's", marked("400", false), true],
])("a send answered %s is final: %s", async (_, answer, final) => {
    const { answered, waiting, write } = await setup();
    answered.set("a1", answer);
    await write("a1");
    expect(await waiting()).toEqual([["a1", final]]);
});

test.each(["403", "404"])(
    "a message answered %s by something else is sent later by itself",
    async (status) => {
        const { answered, sends, shown, waiting, write } = await setup();
        answered.set("a1", marked(status, false));
        await write("a1");
        answered.clear();
        await jest.advanceTimersByTimeAsync(5_000);
        await settle();
        expect(sends()).toEqual(["a1", "a1"]);
        expect(await shown()).toEqual(["a1"]);
        expect(await waiting()).toEqual([]);
    }
);

test("a held message is tried again by itself, after pauses that grow up to a limit", async () => {
    const { answered, sends, waiting, write } = await setup();
    answered.set("a1", failure("500"));
    await write("a1");
    let tries = 1;
    for (const seconds of [5, 10, 20, 40, 80, 160, 300, 300]) {
        await jest.advanceTimersByTimeAsync(seconds * 1_000 - 1);
        await settle();
        expect(sends()).toHaveLength(tries);
        await jest.advanceTimersByTimeAsync(1);
        await settle();
        expect(sends()).toHaveLength(++tries);
    }
    answered.clear();
    await jest.advanceTimersByTimeAsync(300_000);
    await settle();
    expect(await waiting()).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
    // Once nothing is held, the next pause is the short one again.
    answered.set("a2", failure("500"));
    await write("a2");
    tries = sends().length;
    await jest.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(sends()).toHaveLength(tries + 1);
});

test("writing more does not push the retry of a held message away", async () => {
    const { answered, sends, write } = await setup();
    answered.set("a1", failure("500"));
    await write("a1");
    await jest.advanceTimersByTimeAsync(4_000);
    await write("b1", "c2");
    expect(jest.getTimerCount()).toBe(1);
    const before = sends().length;
    await jest.advanceTimersByTimeAsync(1_000);
    await settle();
    expect(sends().slice(before)).toEqual(["a1"]);
});

test("a held message is still tried again when the connection's answer stops the rest", async () => {
    const { sync, link, answered, sends, write } = await setup();
    link.up = false;
    await write("a1");
    await write("b1", "c2");
    link.up = true;
    answered.set("a1", failure("500"));
    answered.set("b1", failure("429"));
    await sync.flush();
    expect(jest.getTimerCount()).toBe(1);
    answered.clear();
    await jest.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(sends().slice(-2)).toEqual(["a1", "b1"]);
});

test.each([
    ["no answer", null],
    ["a 429", failure("429")],
])("a retry that ends in %s is followed by another", async (_, answer) => {
    const { answered, sends, waiting, write } = await setup();
    answered.set("a1", failure("500"));
    await write("a1");
    answered.set("a1", answer);
    await jest.advanceTimersByTimeAsync(5_000);
    await settle();
    expect(sends()).toHaveLength(2);
    answered.clear();
    await jest.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(await waiting()).toEqual([]);
});

test("after stop nothing is sent again by itself", async () => {
    const { sync, answered, sends, write } = await setup();
    answered.set("a1", failure("500"));
    await write("a1");
    expect(jest.getTimerCount()).toBe(1);
    sync.stop();
    expect(jest.getTimerCount()).toBe(0);
    expect(sends()).toEqual(["a1"]);
});

test("a send that fails after stop sets no retry", async () => {
    const { sync, answered, sends, write } = await setup();
    let answer!: (value: unknown) => void;
    answered.set("a1", new Promise((resolve) => (answer = resolve)));
    const writing = write("a1");
    await settle();
    expect(sends()).toEqual(["a1"]);
    sync.stop();
    answer(failure("500"));
    await writing;
    expect(jest.getTimerCount()).toBe(0);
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

describe("after being away", () => {
    /** Chats c1 to c3 are on the device and up to date; then the connection comes back. */
    async function away() {
        const all = await setup();
        const { store, api, sync, log } = all;
        for (const channelId of ["c1", "c2", "c3"]) await sync.catchUp(channelId);
        await store.setMark("sync.full_round", "1");
        const question = { answer: {} as Record<string, unknown> | Error, since: "" };
        const get = api.get;
        const failing = new Set<string>();
        api.get = async <T>(path: string, query?: Record<string, string | undefined>) => {
            if (path.endsWith("/changed/")) {
                question.since = query?.since ?? "";
                if (question.answer instanceof Error) throw question.answer;
                return question.answer as T;
            }
            const channelId = path.split("/")[4]!;
            if (failing.has(channelId)) throw new ApiError("server", 500);
            return get<T>(path, query);
        };
        const tells = (changed: string[], time = "2026-01-02T00:00:00+00:00") => ({
            server_time: time,
            all: false,
            channel_ids: changed,
            known_ids: ["c1", "c2", "c3"],
        });
        const fetched = () => {
            const chats = log.map((line) => line.split("/")[4]);
            log.length = 0;
            return [...new Set(chats)];
        };
        fetched();
        return { ...all, question, failing, tells, fetched, store };
    }

    test("only chats with something new are fetched", async () => {
        const { sync, question, tells, fetched } = await away();
        question.answer = tells(["c2"]);
        await sync.onConnected();
        expect(fetched()).toEqual(["c2"]);
        await sync.onConnected();
        // The next question starts a little before the last answer.
        expect(question.since).toBe("2026-01-01T23:59:55.000Z");
    });

    test("the open chat is fetched first, then the others as they are named", async () => {
        const { sync, question, tells, first, log } = await away();
        question.answer = tells(["c1", "c2", "c3"]);
        // c3 is the last in the store and on the screen. c9 is not on the device.
        first.push("c3", "c9", "c2", "c3");
        await sync.onConnected();
        expect(log).toEqual(
            ["c3", "c2", "c1"].flatMap((id) => [
                `get /api/v3/channels/${id}/messages/`,
                `get /api/v3/channels/${id}/threads/`,
            ])
        );
    });

    test("an open chat with nothing new is not fetched", async () => {
        const { sync, question, tells, first, fetched } = await away();
        question.answer = tells(["c1"]);
        first.push("c3");
        await sync.onConnected();
        expect(fetched()).toEqual(["c1"]);
    });

    test("once a day every chat is asked, for history that only grew too old", async () => {
        const { sync, question, tells, fetched, store } = await away();
        question.answer = tells([]);
        await store.setMark("sync.full_round", String(-24 * 60 * 60_000));
        await sync.onConnected();
        expect(fetched()).toEqual(["c1", "c2", "c3"]);
        await sync.onConnected();
        expect(fetched()).toEqual([]);
    });

    test("one the server does not know, and one never fetched, are asked for", async () => {
        const { sync, question, tells, fetched } = await away();
        question.answer = { ...tells([]), known_ids: ["c1", "c2", "c4"] };
        await sync.onEvent("message.created", message("m4", { channelId: "c4" }));
        await sync.onConnected();
        expect(fetched()).toEqual(["c3", "c4"]);
    });

    test.each([
        ["cannot tell", { all: true, server_time: "2026-01-02T00:00:00+00:00", channel_ids: [] }],
        ["does not know the question", new ApiError("not-found", 404)],
    ])("a server that %s: every chat is fetched", async (_, answer) => {
        const { sync, question, fetched } = await away();
        question.answer = answer;
        await sync.onConnected();
        expect(fetched()).toEqual(["c1", "c2", "c3"]);
    });

    test("a chat that could not be fetched is tried again, from the same moment", async () => {
        const { sync, question, tells, fetched, failing, store } = await away();
        question.answer = tells(["c2", "c3"]);
        failing.add("c2");
        await sync.onConnected();
        expect(fetched()).toEqual(["c3"]);
        // Not remembered as done: what c2 missed must still be found.
        expect(await store.mark("sync.round")).toBeNull();
        failing.clear();
        await jest.advanceTimersByTimeAsync(5_000);
        await settle();
        expect(fetched()).toEqual(["c2", "c3"]);
        expect(await store.mark("sync.round")).toBe("2026-01-02T00:00:00+00:00");
    });

    test("no answer at all: asked again later, and never after stop", async () => {
        const { sync, question, tells, fetched } = await away();
        question.answer = new ApiError("offline");
        await sync.onConnected();
        expect(fetched()).toEqual([]);
        question.answer = tells(["c1"]);
        await jest.advanceTimersByTimeAsync(5_000);
        await settle();
        expect(fetched()).toEqual(["c1"]);
        question.answer = new ApiError("offline");
        await sync.onConnected();
        sync.stop();
        expect(jest.getTimerCount()).toBe(0);
    });
});

it("keeps nothing that comes of another team's chat, and fetches nothing for it", async () => {
    const { sync, store, away, log } = await setup();
    away.add("c1");
    await sync.onEvent("message.created", message("m1"));
    await sync.onEvent("message.updated", message("m1"));
    await sync.onEvent("message.deleted", { channelId: "c1", id: "m1" });
    expect(await store.channels()).toEqual([]);
    expect(await store.messages("c1")).toEqual([]);
    expect(log).toEqual([]);
});

it("confirms what waited here, whatever is known of its chat", async () => {
    const { sync, away, write, waiting, shown, link } = await setup();
    link.up = false;
    await write("hello");
    away.add("c1");
    await sync.onEvent("message.created", {
        ...message("m1", { bodyText: "hello" }),
        correlation_id: "id-1",
    });
    expect(await waiting()).toEqual([]);
    expect(await shown()).toEqual(["hello"]);
});

it("fetches what it passed over once the chat turns out to be this team's", async () => {
    const { sync, away, answers, shown } = await setup();
    away.add("c1");
    await sync.onEvent("message.created", message("m1"));
    away.delete("c1");
    answers.main = delta([message("m1"), message("m2")]);
    await sync.onEvent("message.created", message("m2"));
    expect(await shown()).toEqual(["m1", "m2"]);
});

it("fetches it as soon as the list has the chat, with no further message", async () => {
    const { sync, away, answers, shown, log } = await setup();
    away.add("c1");
    await sync.onEvent("message.created", message("m1"));
    sync.listed();
    await settle();
    expect(log).toEqual([]);
    away.delete("c1");
    answers.main = delta([message("m1")]);
    sync.listed();
    await settle();
    expect(await shown()).toEqual(["m1"]);
});
