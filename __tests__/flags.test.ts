/** Flags and reminders: what the person sees, and what the server has in the end. */
import { ApiError } from "@shared/api";
import { createFlags, messageRoute } from "@shared/flags";

import { chatMessage, NOW, testFlags } from "./helpers/flags";

const HOUR = 3_600_000;
const running: { stop(): void }[] = [];
afterEach(() => {
    running.splice(0).forEach((one) => one.stop());
    jest.useRealTimers();
});
const setup = async (options?: Parameters<typeof testFlags>[0]) => {
    const made = await testFlags(options);
    running.push(made.flags);
    return made;
};
const settle = () => new Promise((done) => setTimeout(done, 20));

test("a flag shows at once and stays when the server has it", async () => {
    const { flags, server, store } = await setup();
    await store.save(chatMessage("m1"));
    await flags.open();
    const done = flags.flag("m1");
    await Promise.resolve();
    await Promise.resolve();
    expect(flags.get().open).toEqual(["m1"]);
    expect(await done).toBe("done");
    await settle();
    expect(flags.get().flags.get("m1")?.id).toBe(server.flags.get("m1")?.id);
    expect(flags.get().messages.get("m1")?.id).toBe("m1");
});

test("without a connection nothing is changed, and nothing is sent", async () => {
    const { flags, link, server } = await setup();
    await flags.open();
    link.up = false;
    const seen = jest.fn();
    flags.subscribe(seen);
    expect(await flags.flag("m1")).toBe("offline");
    expect(await flags.remind("m1", NOW + HOUR)).toBe("offline");
    expect(await flags.cancelReminder("m1")).toBe("offline");
    expect(seen).not.toHaveBeenCalled();
    expect([server.sent, server.asked]).toEqual([[], []]);
});

test("what the server refuses is taken back, with the reminder that went with it", async () => {
    const { flags, link, store } = await setup();
    await store.save(chatMessage("m1"));
    await flags.remind("m1", NOW + HOUR);
    link.ack = { ok: false };
    expect(await flags.unflag("m1")).toBe("refused");
    expect(flags.get().open).toEqual(["m1"]);
    expect(flags.get().reminders.get("m1")).toBe(NOW + HOUR);
    expect(await flags.complete("m1")).toBe("refused");
    expect(flags.get().flags.get("m1")?.completedAt).toBeFalsy();
});

test("with no answer, the server is asked what it did", async () => {
    const { flags, link, flag } = await setup();
    // It took the flag, and the answer was lost.
    flag("m1");
    link.ack = null;
    expect(await flags.flag("m1")).toBe("offline");
    await settle();
    expect(flags.get().flags.has("m1")).toBe(true);
});

test("done leaves the open ones and takes the reminder along; it can be reopened", async () => {
    const { flags, store } = await setup();
    await store.save(chatMessage("m1"));
    await flags.remind("m1", NOW + HOUR);
    await flags.complete("m1");
    expect(flags.get().open).toEqual([]);
    expect(flags.get().reminders.size).toBe(0);
    // Still known, so that the list can show it as done.
    expect(flags.get().flags.get("m1")?.completedAt).toBeTruthy();
    await flags.refresh();
    expect(flags.get().flags.get("m1")?.completedAt).toBeTruthy();
    await flags.reopen("m1");
    expect(flags.get().open).toEqual(["m1"]);
});

test("a reminder flags the message and tells the other devices; removing it keeps the flag", async () => {
    const { flags, server } = await setup();
    expect(await flags.remind("m1", NOW + HOUR)).toBe("done");
    expect(flags.get().reminders.get("m1")).toBe(NOW + HOUR);
    expect(flags.get().open).toEqual(["m1"]);
    expect(server.sent).toEqual([["flag.add", { message_id: "m1" }]]);
    // Changed: it is flagged already.
    await flags.remind("m1", NOW + 2 * HOUR);
    expect(flags.get().reminders.get("m1")).toBe(NOW + 2 * HOUR);
    expect(server.sent).toHaveLength(1);
    expect(await flags.cancelReminder("m1")).toBe("done");
    expect(flags.get().reminders.size).toBe(0);
    expect(flags.get().open).toEqual(["m1"]);
});

test.each([
    [new ApiError("rejected", 400), "refused"],
    [new ApiError("server", 500), "unsure"],
    [new ApiError("offline"), "unsure"],
    [new ApiError("offline", undefined, false, true), "offline"],
])("a reminder that failed with %s is %s, and is not shown", async (problem, outcome) => {
    const { flags, link } = await setup();
    link.refuse = problem;
    expect(await flags.remind("m1", NOW + HOUR)).toBe(outcome);
    expect(flags.get().reminders.size).toBe(0);
    await settle();
});

test("a reminder goes when its time has come", async () => {
    let now = NOW;
    const { flags } = await setup({ now: () => now });
    await flags.remind("m1", NOW + 40);
    expect(flags.get().reminders.size).toBe(1);
    now = NOW + 41;
    await new Promise((done) => setTimeout(done, 80));
    expect(flags.get().reminders.size).toBe(0);
});

test("the list has the messages: from the device, else from the server, without those that are gone", async () => {
    const { flags, server, store, flag } = await setup();
    await store.save(chatMessage("here"));
    await store.save(chatMessage("deleted", { deletedAt: "2026-12-24T08:30:00Z" }));
    server.messages.set("away", chatMessage("away", { channelId: "c2" }));
    ["here", "deleted", "away", "unknown"].forEach(flag);
    await flags.open();
    expect(flags.get().status).toBe("loading");
    await flags.onConnected();
    // Newest flag first.
    expect(flags.get().open).toEqual(["away", "here"]);
    expect(flags.get().messages.get("away")?.channelId).toBe("c2");
    // A lone old message would leave a gap in its chat.
    expect(await store.byIds(["away"])).toEqual([]);
    expect(server.asked).not.toContain("/api/v3/messages/here/");
});

test("all of it is there again without a connection", async () => {
    const { flags, server, flag, link, make } = await setup();
    server.messages.set("away", chatMessage("away"));
    flag("away");
    server.reminders.set("away", new Date(NOW + HOUR).toISOString());
    await flags.onConnected();
    await settle();
    link.up = false;
    const next = make();
    running.push(next);
    await next.open();
    expect(next.get()).toMatchObject({ status: "ready", open: ["away"] });
    expect(next.get().messages.get("away")?.bodyText).toBe("Words of away");
    expect(next.get().reminders.get("away")).toBe(NOW + HOUR);
});

test("a change made while the list was on its way is not lost", async () => {
    const { flags, link } = await setup();
    link.before = async () => {
        link.before = null;
        await flags.flag("m1");
    };
    await flags.onConnected();
    expect(flags.get().flags.has("m1")).toBe(true);
});

test("what another device did shows here, and its reminder is asked for", async () => {
    const { flags, server, flag } = await setup();
    await flags.open();
    const made = flag("m1");
    server.reminders.set("m1", new Date(NOW + HOUR).toISOString());
    flags.onEvent("flag.added", { flag: made });
    expect(flags.get().flags.has("m1")).toBe(true);
    await new Promise((done) => setTimeout(done, 1_100));
    expect(flags.get().reminders.get("m1")).toBe(NOW + HOUR);
    flags.onEvent("flag.completed", { flag: { ...made, completedAt: "x" } });
    expect(flags.get().open).toEqual([]);
    flags.onEvent("flag.uncompleted", { flag: made });
    flags.onEvent("flag.removed", { messageId: "m1" });
    expect(flags.get().flags.size).toBe(0);
    flags.onEvent("flag.added", { flag: null });
    flags.onEvent("message.created", { messageId: "m1" });
    expect(flags.get().flags.size).toBe(0);
});

test("an edit shows in the list, and a message that is deleted leaves it", async () => {
    const { flags, store } = await setup();
    await store.save(chatMessage("m1"));
    await flags.flag("m1");
    await settle();
    await store.patch("m1", { bodyText: "Other words" });
    await settle();
    expect(flags.get().messages.get("m1")?.bodyText).toBe("Other words");
    await store.patch("m1", { deletedAt: "2026-12-24T09:00:00Z" });
    await settle();
    expect(flags.get().open).toEqual([]);
});

test("a chat the person left takes its flagged messages along", async () => {
    const { flags, store } = await setup();
    await store.save(chatMessage("m1"));
    await flags.flag("m1");
    await settle();
    await store.forget("c1");
    await settle();
    expect(flags.get().open).toEqual([]);
});

test("a first list that cannot be loaded says so, and can be asked for again", async () => {
    const { flags, link, flag, server } = await setup();
    server.messages.set("m1", chatMessage("m1"));
    flag("m1");
    link.up = false;
    await flags.open();
    await flags.refresh();
    expect(flags.get().status).toBe("failed");
    link.up = true;
    await flags.retry();
    expect(flags.get()).toMatchObject({ status: "ready", open: ["m1"] });
});

test("with no copy and no connection there is nothing to wait for", async () => {
    const { flags } = await setup();
    await flags.open();
    flags.onOffline();
    expect(flags.get().status).toBe("failed");
});

test("a build with no servers has what is on the device", async () => {
    const { store, chats } = await setup();
    const flags = createFlags({
        store,
        api: null,
        send: async () => null,
        connected: () => false,
        chats,
    });
    running.push(flags);
    await flags.open();
    await flags.refresh();
    expect(flags.get()).toMatchObject({ status: "ready", open: [] });
});

test("one that is gone does not come back while it is asked for again, nor offline", async () => {
    const { flags, flag, make } = await setup();
    flag("gone");
    await flags.onConnected();
    const counts: number[] = [];
    flags.subscribe(() => counts.push(flags.get().open.length));
    await flags.refresh();
    expect(new Set(counts)).toEqual(new Set([0]));
    await settle();
    const next = make();
    running.push(next);
    await next.open();
    expect(next.get().open).toEqual([]);
});

test("one the server has trouble with does not hold up the others", async () => {
    const { flags, flag, link, server } = await setup();
    ["m1", "m2", "m3"].forEach((id) => server.messages.set(id, chatMessage(id)));
    ["m1", "m2", "m3"].forEach(flag);
    link.broken.add("m3");
    await flags.onConnected();
    expect([...flags.get().messages.keys()].sort()).toEqual(["m1", "m2"]);
});

test("a chat that was loaded anew without the message: the server is asked for it", async () => {
    const { flags, flag, server, store } = await setup();
    server.messages.set("m1", chatMessage("m1"));
    flag("m1");
    await flags.onConnected();
    server.messages.set("m1", chatMessage("m1", { bodyText: "Changed since" }));
    await store.applyDelta("c1", "main", {
        server_time: "2026-12-24T09:00:00Z",
        force_full_reload: true,
        data: { messages: [chatMessage("m9")] },
    });
    await settle();
    expect(flags.get().messages.get("m1")?.bodyText).toBe("Changed since");
});

test("flags of the person's other teams are not shown here", async () => {
    const { flags, flag, server, chats } = await setup();
    server.messages.set("m1", chatMessage("m1"));
    server.messages.set("m2", chatMessage("m2", { channelId: "of-another-team" }));
    ["m1", "m2"].forEach(flag);
    await flags.onConnected();
    expect(flags.get().open).toEqual(["m1"]);
    chats.set(["of-another-team"]);
    expect(flags.get().open).toEqual(["m2"]);
});

test("a message opens in its chat, and a reply in its thread", () => {
    expect(messageRoute(chatMessage("m1"))).toBe("/chat/c1?messageId=m1");
    const reply = chatMessage("m2", { isThreadReply: true, threadRootId: "m1" });
    expect(messageRoute(reply)).toBe("/chat/c1/thread/m1?messageId=m2");
});
