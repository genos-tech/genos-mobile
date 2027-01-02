import { ApiError } from "@shared/api";
import { type Inbox, kindOf } from "@shared/inbox";

import {
    activity,
    FakeServer,
    item,
    NOW,
    question,
    settled,
    stopInboxes,
    testInbox,
} from "./helpers/inbox";

afterEach(stopInboxes);

const requests = (inbox: Inbox) => inbox.get().requests.map((one) => one.entry.key);
const activities = (inbox: Inbox) =>
    inbox.get().activities.map((one) => `${one.entry.key}${one.read ? " read" : ""}`);
const request = (inbox: Inbox, key: string) =>
    inbox.get().requests.find((one) => one.entry.key === key);
const ANSWER = "POST /api/v2/task/questions/answer/";
const APPROVE = "POST /api/v2/note/role/fromInbox/";
const TELL = "POST /api/v2/inbox/";
const FEED = "/api/v3/activities/";

function full() {
    const server = new FakeServer();
    server.questions = [question(1)];
    server.items = [
        item(2, 4, { itemOptionals: { note_title: "Demo script", note_type: 1, note_id: 7 } }),
        item(3, 9, { itemOptionals: { kind: "todo_reminder", preview: "Call the print shop" } }),
        item(4, 10, { isRead: true, itemBody: { title: "Morning report", text: "2 are late" } }),
        item(5, 2, { requestStatus: "approved", isRead: true }),
        item(6, 0, { itemOptionals: { kind: "core_trial_notice" } }),
    ];
    server.activities = [
        activity("a"),
        activity("b", { isRead: true }),
        activity("dm", { activityType: 5 }),
    ];
    return server;
}

test("three lists become one inbox: requests, activities, and what is new of them", async () => {
    const { inbox } = await testInbox(full());
    expect(inbox.get().status).toBe("loading");
    await inbox.onConnected();
    // Not in it: an answered request, what a plan costs, and a plain message of a chat.
    expect(requests(inbox)).toEqual(["question:1", "item:2"]);
    expect(activities(inbox)).toEqual(["feed:a", "feed:b read", "item:3", "item:4 read"]);
    expect(inbox.get()).toMatchObject({ status: "ready", open: 2, unread: 2, asOf: NOW });
});

test("the next start shows the device's copy, and only asks for what changed", async () => {
    const { inbox, server, open } = await testInbox(full());
    await inbox.onConnected();
    server.up = false;
    const next = await open();
    expect(requests(next)).toEqual(["question:1", "item:2"]);
    expect(next.get()).toMatchObject({ status: "ready", unread: 2, asOf: NOW });

    server.up = true;
    Object.assign(server.items[1]!, { isDeleted: true, changed: server.clock });
    server.items.push(item(9, 9, { changed: server.clock }));
    server.activities = [
        activity("c", { changed: server.clock }),
        activity("a", { isRead: true }),
    ];
    await next.onConnected();
    expect(server.asked["/api/v2/inbox/"]!.at(-1)).toBeDefined();
    expect(server.asked[FEED]!.at(-1)).toBeDefined();
    // Read on another device, deleted, or new since: nothing of it needs a whole reload.
    expect(activities(next)).toEqual(["feed:a read", "feed:c", "item:4 read", "item:9"]);
});

test("something old stays only while it is not seen", async () => {
    const server = new FakeServer();
    const old = new Date(NOW - 40 * 86_400_000).toISOString();
    server.items = [item(1, 9, { tsSent: old }), item(2, 9, { tsSent: old, isRead: true })];
    const { inbox } = await testInbox(server);
    await inbox.onConnected();
    expect(activities(inbox)).toEqual(["item:1"]);
});

test("done is done at once, and on the server; the count follows", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    await Promise.all([inbox.mark("item:3", true), inbox.mark("feed:a", true)]);
    expect(inbox.get().unread).toBe(0);
    await settled(() => server.items[1]!.isRead === true && server.activities[0]!.isRead === true);
    // Both can be taken back.
    await inbox.mark("item:3", false);
    await inbox.mark("feed:a", false);
    await settled(() => server.items[1]!.isRead === false);
    await settled(() => server.activities[0]!.isRead === false);
    expect(server.calls).toContain("PUT /api/v3/activities/a/read/");
    expect(activities(inbox)).toEqual(["feed:a", "feed:b read", "item:3", "item:4 read"]);
});

test("taken back without a network: the Done that waited is not sent", async () => {
    const { inbox, server, open, store } = await testInbox(full());
    await inbox.onConnected();
    server.up = false;
    inbox.onOffline();
    const entry = inbox.get().activities[0]!.entry;
    await inbox.mark("feed:a", true);
    await inbox.takeBack(entry);
    expect(activities(inbox)[0]).toBe("feed:a");
    inbox.stop();

    const next = await open();
    server.up = true;
    server.calls = [];
    await next.onConnected();
    await settled(() => server.calls.includes("PUT /api/v3/activities/a/read/"));
    expect(server.calls).not.toContain("PUT /api/v3/activities/read-batch/");
    expect(server.activities[0]!.isRead).toBe(false);
    expect(activities(next)[0]).toBe("feed:a");
    expect(await store.waiting()).toEqual([]);
});

test("an old row taken back while its Done is being sent stays", async () => {
    const server = new FakeServer();
    const old = new Date(NOW - 40 * 86_400_000).toISOString();
    server.items = [item(1, 9, { tsSent: old })];
    const { inbox } = await testInbox(server);
    await inbox.onConnected();
    const entry = inbox.get().activities[0]!.entry;
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    await inbox.mark("item:1", true);
    await settled(() => server.calls.includes("PUT /api/v2/inbox/"));
    await inbox.takeBack(entry);
    server.gate = null;
    release();
    await settled(() => server.items[0]!.isRead === false);
    expect(activities(inbox)).toEqual(["item:1"]);
});

test("a row the server took away after its Done does not come back with Undo", async () => {
    const { inbox, server, store } = await testInbox(full());
    await inbox.onConnected();
    const entry = inbox.get().activities[0]!.entry;
    await inbox.mark("feed:a", true);
    await settled(() => server.activities[0]!.isRead === true);
    server.activities = server.activities.slice(1);
    await inbox.refresh();
    await inbox.takeBack(entry);
    await settled(() => server.calls.includes("PUT /api/v3/activities/a/read/"));
    expect(activities(inbox)).not.toContain("feed:a");
    expect((await store.entries()).map(({ key }) => key)).not.toContain("feed:a");
});

test("an old row that left with its Done comes back when it is taken back", async () => {
    const server = new FakeServer();
    const old = new Date(NOW - 40 * 86_400_000).toISOString();
    server.items = [item(1, 9, { tsSent: old })];
    const { inbox } = await testInbox(server);
    await inbox.onConnected();
    const entry = inbox.get().activities[0]!.entry;
    await inbox.mark("item:1", true);
    await settled(() => server.items[0]!.isRead === true && !inbox.get().activities.length);
    await inbox.takeBack(entry);
    await settled(() => server.items[0]!.isRead === false);
    expect(activities(inbox)).toEqual(["item:1"]);
});

test("without a network everything waits on the device, also when the app ends, and goes once", async () => {
    const { inbox, server, open, store } = await testInbox(full());
    server.activities.push(activity("e"));
    await inbox.onConnected();
    server.up = false;
    inbox.onOffline();
    await inbox.answer("question:1", { choice: "80 mm" });
    await inbox.decide("item:2", "approved");
    await inbox.mark("feed:a", true);
    await inbox.mark("feed:e", true);
    expect(request(inbox, "question:1")!.waiting).toEqual({ do: "answer", choice: "80 mm" });
    expect(inbox.get()).toMatchObject({ open: 0, unread: 1 });
    inbox.stop();

    const next = await open();
    expect(request(next, "question:1")!.waiting).toEqual({ do: "answer", choice: "80 mm" });
    expect(next.get()).toMatchObject({ open: 0, unread: 1 });
    server.up = true;
    server.calls = [];
    await next.onConnected();
    expect(request(next, "question:1")!.result).toEqual({ is: "answered", answer: "80 mm" });
    expect(request(next, "item:2")!.result).toEqual({ is: "approved" });
    expect(server.answered).toHaveLength(1);
    const count = (name: string) => server.calls.filter((call) => call === name).length;
    expect([count(ANSWER), count(APPROVE), count(TELL)]).toEqual([1, 1, 1]);
    // Two mentions, one call.
    expect(count("PUT /api/v3/activities/read-batch/")).toBe(1);
    expect(await store.waiting()).toEqual([]);
});

test("the person who asked is told, in the words the web uses", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    await inbox.decide("item:2", "approved");
    await settled(() => server.notices.length === 1);
    expect(server.notices[0]).toMatchObject({
        receiver_id: "clara",
        item_type: 0,
        item_body: [
            {
                content: [
                    { text: "Your request was approved — you can now view the note: " },
                    { text: "Demo script", styles: { bold: true, textColor: "pink" } },
                ],
            },
            { content: [] },
        ],
    });
    expect(server.notices[0]).not.toHaveProperty("item_optionals");
});

test("a rejection is told, too", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    await inbox.decide("item:2", "rejected");
    await settled(() => server.notices.length === 1);
    expect(JSON.stringify(server.notices[0])).toContain("has been declined");
    expect(request(inbox, "item:2")!.result).toEqual({ is: "rejected" });
});

test.each([
    ["note", APPROVE, { note_title: "Demo script", note_type: 1, note_id: 7 }, 4],
    ["project", "POST /api/v2/project/join/fromInbox/", { project_id: 4, project_name: "P" }, 2],
])(
    "an approval of a %s whose answer is lost is repeated, and the person is told once",
    async (_, path, itemOptionals, type) => {
        const fake = new FakeServer();
        fake.items = [item(2, type as number, { itemOptionals })];
        const { inbox, server, open } = await testInbox(fake);
        await inbox.onConnected();
        server.lose.add(path as string);
        await inbox.decide("item:2", "approved");
        await settled(() => server.items[0]!.requestStatus === "approved");
        inbox.stop();
        expect(server.notices).toHaveLength(0);
        const next = await open();
        await next.onConnected();
        expect(server.notices).toHaveLength(1);
        expect(JSON.stringify(server.notices[0])).toMatch(/Demo script|Kiosk launch/);
        expect(server.notices[0]).toMatchObject({ receiver_id: "clara" });
        expect(request(next, "item:2")!.result).toEqual({ is: "approved" });
    }
);

test.each(["approved", "rejected"] as const)(
    "a server that tells the person itself, %s: the app files no notice",
    async (verdict) => {
        const fake = full();
        fake.tellsItself = true;
        const { inbox, server, store } = await testInbox(fake);
        await inbox.onConnected();
        await inbox.decide("item:2", verdict);
        await settled(() => !!request(inbox, "item:2")?.result);
        expect(request(inbox, "item:2")!.result).toEqual({ is: verdict });
        expect(server.calls).not.toContain(TELL);
        expect(await store.waiting()).toEqual([]);
    }
);

test("a lost answer of a server that tells the person itself: repeated, still no notice", async () => {
    const fake = new FakeServer();
    fake.tellsItself = true;
    fake.items = [item(2, 2, { itemOptionals: { project_id: 4, project_name: "P" } })];
    const { inbox, server, open } = await testInbox(fake);
    await inbox.onConnected();
    server.lose.add("POST /api/v2/project/join/fromInbox/");
    await inbox.decide("item:2", "approved");
    await settled(() => server.items[0]!.requestStatus === "approved");
    inbox.stop();
    const next = await open();
    await next.onConnected();
    expect(request(next, "item:2")!.result).toEqual({ is: "approved" });
    expect(server.calls).not.toContain(TELL);
});

test("approved on another device: said, and nobody is told a second time", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    Object.assign(server.items[0]!, { requestStatus: "approved", changed: server.clock });
    await inbox.decide("item:2", "approved");
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "item:2")!.result).toEqual({
        is: "already-decided",
        verdict: "approved",
    });
    expect(server.notices).toHaveLength(0);
});

test("the app ends between the approval and the notice: the notice is sent at the next start", async () => {
    const { inbox, server, open } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(TELL, new ApiError("offline"));
    await inbox.decide("item:2", "approved");
    await settled(() => request(inbox, "item:2")?.waiting?.do === "tell");
    inbox.stop();
    server.refuse.clear();
    const next = await open();
    await next.onConnected();
    expect(server.notices).toHaveLength(1);
});

test("a project that was approved elsewhere: nobody is told a second time either", async () => {
    const fake = new FakeServer();
    fake.items = [item(2, 2, { itemOptionals: { project_id: 4, project_name: "P" } })];
    const { inbox, server } = await testInbox(fake);
    await inbox.onConnected();
    server.items[0]!.requestStatus = "approved";
    await inbox.decide("item:2", "approved");
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "item:2")!.result).toEqual({ is: "approved" });
    expect(server.notices).toHaveLength(0);
});

test("a notice that is refused is said, and the approval stands", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(TELL, new ApiError("rejected", 400));
    await inbox.decide("item:2", "approved");
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "item:2")!.result).toEqual({ is: "approved", notTold: true });
});

test("someone was faster: the real answer is shown, not this one", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.answerElsewhere(server.questions[0]!, "58 mm", "Aiko Mori");
    server.items[0]!.requestStatus = "rejected";
    server.items[0]!.changed = server.clock;
    await inbox.answer("question:1", { choice: "80 mm" });
    await inbox.decide("item:2", "approved");
    await settled(
        () => !!request(inbox, "question:1")?.result && !!request(inbox, "item:2")?.result
    );
    expect(request(inbox, "question:1")!.result).toEqual({
        is: "already",
        answer: "58 mm",
        by: "Aiko Mori",
    });
    expect(request(inbox, "item:2")!.result).toEqual({
        is: "already-decided",
        verdict: "rejected",
    });
    expect(server.notices).toHaveLength(0);
});

test("an answer whose reply is lost counts as given, not as someone else's", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.lose.add(ANSWER);
    await inbox.answer("question:1", { choice: "80 mm" });
    await settled(() => server.answered.length === 1);
    // The first of these still belongs to the try that failed.
    await inbox.refresh();
    await inbox.refresh();
    expect(request(inbox, "question:1")!.result).toEqual({ is: "answered", answer: "80 mm" });
});

test("refused: the buttons come back with a word about it, and another try is possible", async () => {
    const { inbox, server, open } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(ANSWER, new ApiError("forbidden", 403, true));
    await inbox.answer("question:1", { choice: "80 mm" });
    await settled(() => request(inbox, "question:1")?.refused);
    expect(inbox.get().open).toBe(2);
    // It is not sent again by itself, also not after a new start.
    server.calls = [];
    const next = await open();
    await next.onConnected();
    expect(server.calls).not.toContain(ANSWER);
    expect(request(next, "question:1")).toMatchObject({ refused: true, waiting: null });
    server.refuse.clear();
    await next.answer("question:1", { choice: "58 mm" });
    await settled(() => !!request(next, "question:1")?.result);
    expect(server.answered[0]!.answer).toMatchObject({ choice: "58 mm" });
});

test("what the server refused and no longer asks for leaves the inbox", async () => {
    const { inbox, server, store } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(ANSWER, new ApiError("forbidden", 403, true));
    await inbox.answer("question:1", { choice: "80 mm" });
    await settled(() => request(inbox, "question:1")?.refused);
    server.questions = [];
    await inbox.refresh();
    expect(requests(inbox)).toEqual(["item:2"]);
    expect(await store.waiting()).toEqual([]);
});

test("a question that is gone says so", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.questions = [];
    await inbox.answer("question:1", { choice: "80 mm" });
    await settled(() => !!request(inbox, "question:1")?.result);
    expect(request(inbox, "question:1")!.result).toEqual({ is: "closed" });
    // It stays until the person has moved on.
    await inbox.refresh();
    expect(requests(inbox)).toContain("question:1");
    inbox.tidy();
    expect(requests(inbox)).toEqual(["item:2"]);
});

test("own words are kept while typing, and gone once they are sent", async () => {
    const server = new FakeServer();
    server.questions = [question(1, { options: [] })];
    const { inbox, open, store } = await testInbox(server);
    await inbox.onConnected();
    await inbox.saveDraft("question:1", "The wide one");
    const next = await open();
    expect(next.get().drafts["question:1"]).toBe("The wide one");
    await next.onConnected();
    await next.answer("question:1", { text: "The wide one" });
    await settled(() => !!request(next, "question:1")?.result);
    expect(server.answered[0]!.answer).toMatchObject({ choice: "The wide one" });
    await settled(() => next.get().drafts["question:1"] === undefined);
    expect(await store.drafts()).toEqual({});
});

test("two taps are one answer", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    await Promise.all([
        inbox.answer("question:1", { choice: "80 mm" }),
        inbox.answer("question:1", { choice: "58 mm" }),
    ]);
    await settled(() => !!request(inbox, "question:1")?.result);
    expect(server.answered[0]!.answer).toMatchObject({ choice: "80 mm" });
    expect(server.calls.filter((call) => call === ANSWER)).toHaveLength(1);
});

test("a full device: nothing is shown as done that would not be kept", async () => {
    const { inbox, store } = await testInbox(full());
    await inbox.onConnected();
    jest.spyOn(store, "putWaiting").mockRejectedValue(new Error("disk full"));
    await expect(inbox.answer("question:1", { choice: "80 mm" })).rejects.toThrow("disk full");
    await expect(inbox.mark("feed:a", true)).rejects.toThrow("disk full");
    expect(request(inbox, "question:1")!.waiting).toBeNull();
    expect(activities(inbox)).toContain("feed:a");
});

test("one call the server cannot do now does not hold up the others", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(ANSWER, new ApiError("server", 500));
    await inbox.answer("question:1", { choice: "80 mm" });
    await inbox.decide("item:2", "approved");
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "question:1")!.waiting).not.toBeNull();
    // The lists still come, too.
    server.activities.unshift(activity("new", { changed: server.clock + 1 }));
    await inbox.refresh();
    expect(activities(inbox)).toContain("feed:new");
});

test("an answer from before a tap does not undo it", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    const running = inbox.refresh();
    await settled(() => server.asked[FEED]!.length === 2);
    const marked = inbox.mark("feed:a", true);
    inbox.onEvent("activity.created", activity("live"));
    release();
    await Promise.all([running, marked]);
    expect(activities(inbox)).toEqual(expect.arrayContaining(["feed:a read"]));
    server.activities.push(activity("live"));
    await inbox.refresh();
    expect(activities(inbox)).toEqual(expect.arrayContaining(["feed:a read", "feed:live"]));
});

test("answered elsewhere while the list was on its way: nothing of it is lost", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    Object.assign(server.items[0]!, { requestStatus: "approved", changed: server.clock + 1 });
    Object.assign(server.items[1]!, { isDeleted: true, changed: server.clock + 1 });
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    const running = inbox.refresh();
    await settled(() => server.asked[FEED]!.length === 2);
    // The person is faster than the list, which already has both changes.
    await Promise.all([inbox.decide("item:2", "rejected"), inbox.mark("item:3", true)]);
    release();
    await running;
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "item:2")!.result).toEqual({
        is: "already-decided",
        verdict: "approved",
    });
    await inbox.refresh();
    inbox.tidy();
    expect(requests(inbox)).toEqual(["question:1"]);
    expect(activities(inbox)).not.toContain("item:3 read");
});

test("a request that was withdrawn says so", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.items.shift();
    await inbox.decide("item:2", "approved");
    await settled(() => !!request(inbox, "item:2")?.result);
    expect(request(inbox, "item:2")!.result).toEqual({ is: "closed" });
});

test("a page from something in between is not the server's answer", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(TELL, new ApiError("not-found", 404));
    server.refuse.set("PUT /api/v2/inbox/", new ApiError("forbidden", 403));
    await inbox.decide("item:2", "approved");
    await inbox.mark("item:3", true);
    await settled(() => request(inbox, "item:2")?.waiting?.do === "tell");
    expect(activities(inbox)).toContain("item:3 read");
    server.refuse.clear();
    await inbox.refresh();
    expect(server.notices).toHaveLength(1);
    expect(server.items[1]!.isRead).toBe(true);
    expect(request(inbox, "item:2")!.result).toEqual({ is: "approved" });
});

test("a row that could not be written to the device is written the next time", async () => {
    const { inbox, server, store, open } = await testInbox(full());
    await inbox.onConnected();
    server.items.push(item(9, 9, { changed: server.clock + 1 }));
    server.questions = [];
    jest.spyOn(store, "putEntries").mockRejectedValueOnce(new Error("disk full"));
    jest.mocked(store.putEntries).mockRejectedValueOnce(new Error("disk full"));
    await inbox.refresh();
    await inbox.refresh();
    const next = await open();
    expect(activities(next)).toContain("item:9");
    expect(requests(next)).toEqual(["item:2"]);
});

test("a mention arrives live, only once and only of this team", async () => {
    const { inbox, server, open } = await testInbox(full());
    await inbox.onConnected();
    server.activities.push(activity("live"));
    inbox.onEvent("activity.created", activity("live"));
    inbox.onEvent("activity.created", activity("live"));
    inbox.onEvent("activity.created", activity("other", { teamId: "another" }));
    inbox.onEvent("activity.created", activity("plain", { activityType: 5 }));
    expect(activities(inbox).filter((key) => /live|other|plain/.test(key))).toEqual(["feed:live"]);
    expect(inbox.get().unread).toBe(3);
    await settled(() => true);
    expect(activities(await open())).toContain("feed:live");
});

test("a deleted message leaves no words behind, on the screen or on the device", async () => {
    const { inbox, db } = await testInbox(full());
    await inbox.onConnected();
    inbox.onEvent("message.deleted", { id: "m-a", channelId: "c1" });
    inbox.onEvent("messages.deleted", { messageIds: ["m-b"], channelId: "c1" });
    const kept = async () =>
        (await db.all<{ json: string }>("SELECT json FROM inbox")).map((row) => row.json).join();
    await settled(() => !JSON.stringify(inbox.get().activities).includes("Words of"));
    expect(await kept()).not.toContain("Words of");
});

test("read elsewhere and deleted while the list was on its way: both arrive", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    Object.assign(server.activities[0]!, { isRead: true, changed: server.clock + 1 });
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    const running = inbox.refresh();
    await settled(() => server.asked[FEED]!.length === 2);
    inbox.onEvent("message.deleted", { id: "m-a", channelId: "c1" });
    release();
    await running;
    expect(activities(inbox)).toContain("feed:a read");
    // The change that was passed over is asked for again.
    const [, first, second] = server.asked[FEED]!;
    expect(second).toBe(first);
});

test("a deletion that could not be written is not forgotten over an older write", async () => {
    const { inbox, server, store, open } = await testInbox(full());
    await inbox.onConnected();
    server.activities.push(activity("live"));
    const write = store.putEntries;
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    jest.spyOn(store, "putEntries")
        .mockImplementationOnce((...values) => gate.then(() => write(...values)))
        .mockRejectedValueOnce(new Error("disk full"));
    inbox.onEvent("activity.created", activity("live"));
    inbox.onEvent("message.deleted", { id: "m-live", channelId: "c1" });
    release();
    await inbox.refresh();
    expect(JSON.stringify((await open()).get().activities)).not.toContain("Words of live");
});

test("a request the server refuses and still asks for keeps its buttons", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(APPROVE, new ApiError("forbidden", 403, true));
    await inbox.decide("item:2", "approved");
    await settled(() => request(inbox, "item:2")?.refused);
    expect(request(inbox, "item:2")!.result).toBeNull();
});

test("changes elsewhere are asked for soon, and only when they matter", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
        const { inbox, server } = await testInbox(full());
        await inbox.onConnected();
        const asked = () => server.asked[FEED]!.length;
        const soon = async (name: string, payload: object) => {
            const before = asked();
            inbox.onEvent(name, payload);
            jest.advanceTimersByTime(1_000);
            for (let i = 0; i < 40; i += 1) await new Promise((done) => setImmediate(done));
            return asked() - before;
        };
        expect(await soon("inbox.changed", { userId: "me", teamId: "t" })).toBe(1);
        expect(await soon("inbox.changed", { userId: "me", teamId: "other" })).toBe(0);
        expect(await soon("read.advanced", { channelId: "c1" })).toBe(1);
        expect(await soon("read.advanced", { channelId: "c2" })).toBe(0);
        expect(await soon("channel.member_removed", { userId: "ben" })).toBe(0);
        expect(await soon("channel.member_removed", { userId: "me" })).toBe(1);
        expect(await soon("membership.removed", {})).toBe(1);
        // Done or not done elsewhere; the echo of what is so here already asks nothing.
        const done = (activityIds: string[], isRead: boolean) =>
            soon("activity.read_changed", { activityIds, isRead });
        expect(await done(["a"], false)).toBe(0);
        expect(await done(["b"], true)).toBe(0);
        expect(await done(["a"], true)).toBe(1);
        expect(await done(["b"], false)).toBe(1);
        // An open inbox asks for questions every minute, and stops when it is left.
        const stop = inbox.watch();
        for (let i = 0; i < 40; i += 1) await new Promise((done) => setImmediate(done));
        server.questions.push(question(8));
        jest.advanceTimersByTime(60_000);
        for (let i = 0; i < 40; i += 1) await new Promise((done) => setImmediate(done));
        expect(requests(inbox)).toContain("question:8");
        // It is answered while the list is on its way: the list does not bring it back.
        let release = () => {};
        server.gate = new Promise((done) => (release = done));
        jest.advanceTimersByTime(60_000);
        for (let i = 0; i < 40; i += 1) await new Promise((done) => setImmediate(done));
        const list = release;
        server.gate = null;
        await inbox.answer("question:8", { choice: "80 mm" });
        await settled(() => !!request(inbox, "question:8")?.result);
        list();
        stop();
        for (let i = 0; i < 40; i += 1) await new Promise((done) => setImmediate(done));
        inbox.tidy();
        expect(requests(inbox)).not.toContain("question:8");
        // It was left while that list was on its way: nothing is asked any more.
        const calls = server.calls.length;
        jest.advanceTimersByTime(300_000);
        expect(server.calls.length).toBe(calls);
    } finally {
        jest.useRealTimers();
    }
});

test("the first load fails, says so, and can be tried again", async () => {
    const server = full();
    server.up = false;
    const { inbox } = await testInbox(server);
    await inbox.refresh();
    expect(inbox.get().status).toBe("failed");
    server.up = true;
    const again = inbox.retry();
    expect(inbox.get().status).toBe("loading");
    await again;
    expect(inbox.get().status).toBe("ready");
});

test("one list that fails does not empty or hide the others", async () => {
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.refuse.set(`GET ${FEED}`, new ApiError("server", 500));
    server.questions.push(question(8));
    await inbox.refresh();
    expect(requests(inbox)).toContain("question:8");
    expect(activities(inbox)).toContain("feed:a");
    expect(inbox.get().status).toBe("ready");
});

test("an unchanged row stays the same object, so the screen does not draw it again", async () => {
    const { inbox } = await testInbox(full());
    await inbox.onConnected();
    const [before] = inbox.get().activities;
    const [asked] = inbox.get().requests;
    await inbox.mark("item:3", true);
    await inbox.refresh();
    expect(inbox.get().activities[0]).toBe(before);
    expect(inbox.get().requests[0]).toBe(asked);
});

/** Until a send that failed is over, so that the next one is a new one. */
const quiet = async () => {
    for (let i = 0; i < 50; i += 1) await new Promise((done) => setImmediate(done));
};

/**
 * "Mark all", and the time to take it back is over. The test's own clock says when: a real timer of
 * no time at all can still be waiting after every turn a test gives it.
 */
async function markAllNow(inbox: Inbox) {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
        await inbox.markAll(1_000);
        jest.advanceTimersByTime(1_000);
    } finally {
        jest.useRealTimers();
    }
}

const many = () => {
    const server = new FakeServer();
    server.items = [item(3, 9), item(4, 0, { isRead: true }), item(5, 10), item(6, 4)];
    server.activities = [activity("a"), activity("e"), activity("b", { isRead: true })];
    return server;
};
const marking = (server: FakeServer) =>
    server.calls.filter((call) =>
        /read-batch|mark-read|\/read\/$|PUT \/api\/v2\/inbox/.test(call)
    );

test("mark all is done at once, and sent only after the time to take it back", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
        const { inbox, server, store } = await testInbox(many());
        await inbox.onConnected();
        const done = (await inbox.markAll(1_000))!;
        expect(done.count).toBe(4);
        expect(inbox.get().unread).toBe(0);
        // The request is still waiting for its answer.
        expect(inbox.get().open).toBe(1);
        expect(await store.waiting()).toHaveLength(4);
        // Not even a new list from the server sends it early.
        await inbox.refresh();
        expect(marking(server)).toEqual([]);
        expect(inbox.get().unread).toBe(0);

        jest.advanceTimersByTime(1_000);
        await settled(() => server.items.slice(0, 3).every((row) => row.isRead === true));
        await settled(() => server.activities.every((row) => row.isRead === true));
        expect(marking(server).sort()).toEqual([
            "POST /api/v2/inbox/mark-read/",
            "PUT /api/v3/activities/read-batch/",
        ]);
        // The request was not touched.
        expect(server.items[3]!.isRead).toBe(false);
        expect(await store.waiting()).toEqual([]);
        // Too late now: nothing is taken back that the server has.
        await done.undo();
        expect(inbox.get().unread).toBe(0);
    } finally {
        jest.useRealTimers();
    }
});

test("mark all taken back sends nothing, and keeps what waited before", async () => {
    const { inbox, server, store } = await testInbox(many());
    await inbox.onConnected();
    server.up = false;
    inbox.onOffline();
    await inbox.mark("feed:a", true);
    await quiet();
    const before = await store.waiting();
    const done = (await inbox.markAll(60_000))!;
    expect(done.count).toBe(3);
    await done.undo();
    expect(inbox.get().unread).toBe(3);
    expect(await store.waiting()).toEqual(before);
    server.up = true;
    server.calls = [];
    await inbox.onConnected();
    await settled(() => server.activities[0]!.isRead === true);
    expect(server.items[0]!.isRead).toBe(false);
});

test("the app ends before the time is over: the next start sends it", async () => {
    const { inbox, server, open } = await testInbox(many());
    await inbox.onConnected();
    await inbox.markAll(60_000);
    inbox.stop();
    server.calls = [];
    const next = await open();
    await next.onConnected();
    await settled(() => server.items[0]!.isRead === true);
    expect(server.calls).toContain("POST /api/v2/inbox/mark-read/");
});

test("one taken back on its own after mark all is sent as new", async () => {
    const { inbox, server } = await testInbox(many());
    await inbox.onConnected();
    const entry = inbox.get().activities.find((one) => one.entry.key === "feed:a")!.entry;
    await inbox.markAll(60_000);
    await inbox.takeBack(entry);
    await settled(() => server.calls.includes("PUT /api/v3/activities/a/read/"));
    expect(server.activities[0]!.isRead).toBe(false);
});

test("with nothing new there is nothing to mark, and a full device marks nothing", async () => {
    const { inbox, store } = await testInbox(many());
    await inbox.onConnected();
    jest.spyOn(store, "changeWaiting").mockRejectedValueOnce(new Error("disk full"));
    await expect(inbox.markAll(60_000)).rejects.toThrow("disk full");
    expect(inbox.get().unread).toBe(4);
    await inbox.markAll(0);
    expect(await inbox.markAll(0)).toBeNull();
});

const teamRequests = () => {
    const server = new FakeServer();
    server.items = [
        item(1, 5, { requestStatus: "pending", itemOptionals: { team_name: "Kiosk" } }),
        item(2, 7, { requestStatus: "pending", itemOptionals: { connection_id: "c-1" } }),
        item(3, 8, { requestStatus: "pending", itemOptionals: { grant_id: "g-1" } }),
    ];
    return server;
};

test("requests about the team and another team are answered at their own routes", async () => {
    const { inbox, server } = await testInbox(teamRequests());
    await inbox.onConnected();
    await inbox.decide("item:1", "rejected");
    await inbox.decide("item:2", "approved");
    await inbox.decide("item:3", "approved");
    await settled(() => inbox.get().requests.every((one) => one.result !== null));
    expect(server.decided).toEqual([
        { item_id: 1, decision: "reject" },
        { connection_id: "c-1", accept: true },
        { grant_id: "g-1", accept: true },
    ]);
    // The server tells whoever asked.
    expect(server.notices).toEqual([]);
});

test("a lost answer about another team is this person's, not someone else's", async () => {
    const { inbox, server } = await testInbox(teamRequests());
    await inbox.onConnected();
    server.lose.add("POST /api/v2/team/share/respond/");
    await inbox.decide("item:3", "approved");
    await quiet();
    await inbox.onConnected();
    await settled(() => inbox.get().requests.some((one) => one.result !== null));
    expect(request(inbox, "item:3")!.result).toEqual({ is: "approved" });
});

test("when the call for all of them fails, an answer still goes, and they wait", async () => {
    const server = many();
    const { inbox, store } = await testInbox(server);
    await inbox.onConnected();
    server.refuse.set("POST /api/v2/inbox/mark-read/", new ApiError("server", 500));
    await markAllNow(inbox);
    await quiet();
    await inbox.decide("item:6", "approved");
    await settled(() => server.items[3]!.requestStatus === "approved");
    expect(server.items[0]!.isRead).toBe(false);
    // What did go left the list. What did not go waits.
    expect((await store.waiting()).map(({ entry }) => entry.key).sort()).toEqual([
        "item:3",
        "item:5",
    ]);
    server.refuse.clear();
    await inbox.onConnected();
    await settled(() => server.items[0]!.isRead === true);
});

test("mark all leaves a notice the app does not show unread on the server", async () => {
    const server = many();
    // The notice about the trial is not shown here: newer than one row, older than the others.
    server.items.push(item(4, 0, { itemOptionals: { kind: "core_trial_notice" } }));
    server.items[1]!.itemId = 2;
    server.items.push(item(1, 9), item(7, 9), item(8, 10));
    const { inbox, open } = await testInbox(server);
    await inbox.onConnected();
    const notice = server.items.find((row) => Number(row.itemId) === 4)!;
    // Also after a start of the app, when the lists only say what changed.
    inbox.stop();
    const again = await open();
    await again.onConnected();
    await markAllNow(again);
    await settled(() =>
        server.items.every((row) => row === notice || row.itemType === 4 || row.isRead)
    );
    expect(notice.isRead).not.toBe(true);
    // Those before it still go in one call.
    expect(marking(server).filter((call) => call.includes("mark-read"))).toHaveLength(1);
});

test("mark all from before the app knew of hidden notices does not sweep them up", async () => {
    const server = many();
    server.items.push(item(2, 0, { itemOptionals: { kind: "core_trial_notice" } }));
    const { inbox, open, store } = await testInbox(server);
    await inbox.onConnected();
    // As an app from before left it: nothing is known of hidden rows, and "Mark all" waits.
    await store.putEntries([], [], { "inbox.hidden": "", "inbox.items_since.3": "" });
    server.up = false;
    inbox.onOffline();
    await inbox.markAll(0);
    await quiet();
    inbox.stop();
    server.up = true;
    const notice = server.items.find((row) => row.itemId === 2)!;
    const again = await open();
    await again.onConnected();
    await settled(() =>
        server.items.every((row) => row === notice || row.itemType === 4 || row.isRead)
    );
    expect(notice.isRead).not.toBe(true);
});

/** The feed as the server writes each kind: a close and an assignment under another's type. */
const kinds = () => {
    const server = new FakeServer();
    server.items = [item(3, 9)];
    server.activities = [
        activity("mention"),
        activity("reply", { activityType: 1 }),
        activity("closed", { activityType: 1, meta: { taskClosed: true } }),
        activity("reaction", { activityType: 2 }),
        activity("given", { meta: { taskAssign: true } }),
        activity("assigned", { activityType: 4 }),
        activity("app", { activityType: 6, surfaceType: 10 }),
    ];
    return server;
};

test("each row is one kind or none, by what the server says of it", async () => {
    const { inbox } = await testInbox(kinds());
    await inbox.onConnected();
    const of = Object.fromEntries(
        inbox.get().activities.map(({ entry }) => [entry.key, kindOf(entry)])
    );
    expect(of).toEqual({
        "feed:mention": "mention",
        "feed:reply": "comment",
        "feed:closed": null,
        "feed:reaction": "reaction",
        "feed:given": "assigned",
        "feed:assigned": "assigned",
        "feed:app": null,
        "item:3": null,
    });
});

test("marking one kind marks only those, and never everything up to a number", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
        const server = kinds();
        server.items = [item(3, 9), item(4, 10)];
        const { inbox } = await testInbox(server);
        await inbox.onConnected();
        const done = (await inbox.markAll(1_000, (entry) => kindOf(entry) === "assigned"))!;
        expect(done.count).toBe(2);
        jest.advanceTimersByTime(1_000);
        await settled(() => server.activities.filter((row) => row.isRead === true).length === 2);
        expect(
            server.activities.filter((row) => row.isRead === true).map((row) => row.id)
        ).toEqual(["given", "assigned"]);
        expect(server.items.some((row) => row.isRead === true)).toBe(false);
        expect(marking(server)).toEqual(["PUT /api/v3/activities/read-batch/"]);
        // None of that kind is left.
        expect(await inbox.markAll(0, (entry) => kindOf(entry) === "assigned")).toBeNull();
    } finally {
        jest.useRealTimers();
    }
});

test("one made new again right after mark all stays new on the server", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    try {
        // Three of the inbox's own rows, which one call marks up to the newest.
        const server = new FakeServer();
        server.items = [item(10, 10), item(11, 10), item(12, 10)];
        const { inbox, store } = await testInbox(server);
        await inbox.onConnected();
        await inbox.markAll(1_000);
        await inbox.mark("item:10", false);
        await settled(() => marking(server).length === 1);
        for (let i = 0; i < 50; i += 1) await new Promise((done) => setImmediate(done));
        jest.advanceTimersByTime(1_000);
        await settled(() => server.items.slice(1).every((row) => row.isRead === true));
        for (let i = 0; i < 50; i += 1) await new Promise((done) => setImmediate(done));
        expect(server.items[0]!.isRead).toBe(false);
        expect(await store.waiting()).toEqual([]);
    } finally {
        jest.useRealTimers();
    }
});

test("an answer given with time to take it back is not sent before, and can be", async () => {
    jest.useFakeTimers();
    const { inbox, server } = await testInbox(full());
    await inbox.onConnected();
    server.calls = [];
    await inbox.answer("question:1", { choice: "80 mm" }, 5000);
    expect(request(inbox, "question:1")).toMatchObject({
        waiting: { do: "answer", choice: "80 mm" },
        undoable: true,
    });
    expect(server.calls).toEqual([]);
    await inbox.takeAnswerBack("question:1");
    await jest.advanceTimersByTimeAsync(10_000);
    expect(request(inbox, "question:1")).toMatchObject({ waiting: null, undoable: false });
    expect(server.calls).toEqual([]);

    await inbox.answer("question:1", { choice: "58 mm" }, 5000);
    await jest.advanceTimersByTimeAsync(5000);
    expect(request(inbox, "question:1")!.result).toEqual({ is: "answered", answer: "58 mm" });
});

test("a held answer goes when the app is left, and after a restart", async () => {
    const { inbox, open } = await testInbox(full());
    await inbox.onConnected();
    await inbox.answer("question:1", { choice: "80 mm" }, 60_000);
    // Nothing else is asked for: a sign-out waits for this alone.
    await inbox.releaseAnswers();
    expect(request(inbox, "question:1")!.result).toEqual({ is: "answered", answer: "80 mm" });

    inbox.stop();
    const next = await open();
    expect(next.get().requests.some((one) => one.undoable)).toBe(false);
});
