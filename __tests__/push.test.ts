/** Notifications: the registration, and where a notification leads and when it is not shown. */
import { isOnScreen, linkOf, PUSH_PATH, register, surfaceOf } from "@/features/push/push";
import type { Permission, Phone } from "@/platform/push";

const TEAM = "0b5e1c3a-2f0d-4a57-9d3e-6f1c2b9a8d10";

function fakes({
    permission = "granted" as Permission,
    answer = "granted" as Permission,
    enabled = true,
} = {}) {
    const posted: [string, unknown][] = [];
    const phone: Phone = {
        permission: jest.fn(async () => permission),
        ask: jest.fn(async () => answer),
        address: jest.fn(async () => ({
            token: "ab".repeat(32),
            environment: "sandbox" as const,
            bundleId: "dev.genosai.app.dev",
        })),
        key: jest.fn(async () => "the-key"),
        forget: jest.fn(async () => {}),
        setBadge: jest.fn(async () => {}),
    };
    const api = {
        get: jest.fn(async () => ({ enabled })) as never,
        post: jest.fn(async (path: string, body: unknown) => {
            posted.push([path, body]);
        }) as never,
        delete: jest.fn(async () => {}) as never,
    };
    const run = (over: Partial<Parameters<typeof register>[0]> = {}) =>
        register({
            api,
            phone,
            teamId: TEAM,
            deviceId: "d-1",
            language: "ja",
            ask: true,
            still: () => true,
            ...over,
        });
    return { api, phone, posted, run };
}

test("a phone that allows it is registered with its own key", async () => {
    const { posted, phone, run } = fakes();
    expect(await run()).toBe("registered");
    expect(phone.ask).not.toHaveBeenCalled();
    expect(posted).toEqual([
        [
            PUSH_PATH,
            {
                token: "ab".repeat(32),
                environment: "sandbox",
                bundle_id: "dev.genosai.app.dev",
                calls: true,
                key: "the-key",
                device_id: "d-1",
                language: "ja",
                team_id: TEAM,
                // Calls come as a notification.
                voip_token: "",
            },
        ],
    ]);
});

test("the server is told where a call rings, and a phone without that is registered too", async () => {
    const { posted, run } = fakes();
    await run({ rings: async () => "cd".repeat(32) });
    expect(posted.at(-1)![1]).toMatchObject({ voip_token: "cd".repeat(32) });
    await run({ rings: async () => Promise.reject(new Error("none")) });
    expect(posted.at(-1)![1]).toMatchObject({ voip_token: "" });
});

test("nobody is asked before it is a moment to ask", async () => {
    const { api, phone, run } = fakes({ permission: "undetermined" });
    expect(await run({ ask: false })).toBe("not-asked");
    expect(phone.ask).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
});

test("nobody is asked while the server sends no notifications", async () => {
    const { phone, posted, run } = fakes({ permission: "undetermined", enabled: false });
    expect(await run()).toBe("off");
    expect(phone.ask).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
});

test("asking, and then registering", async () => {
    const { phone, posted, run } = fakes({ permission: "undetermined" });
    expect(await run()).toBe("registered");
    expect(phone.ask).toHaveBeenCalledTimes(1);
    expect(posted).toHaveLength(1);
});

test("a no is kept to, and no key is made", async () => {
    for (const fake of [
        fakes({ permission: "denied" }),
        fakes({ permission: "undetermined", answer: "denied" }),
    ]) {
        expect(await fake.run()).toBe("refused");
        expect(fake.phone.key).not.toHaveBeenCalled();
        expect(fake.posted).toEqual([]);
    }
});

test("a phone switched off in the Settings is taken off the server", async () => {
    const { api, run } = fakes({ permission: "denied" });
    await run({ ask: false });
    expect(api.delete).toHaveBeenCalledWith(PUSH_PATH);
});

test("nothing is registered for someone who signed out meanwhile", async () => {
    const { posted, phone, run } = fakes();
    let signedIn = true;
    phone.address = async () => {
        signedIn = false;
        return { token: "ab".repeat(32), environment: "sandbox", bundleId: "x" };
    };
    await run({ still: () => signedIn });
    expect(phone.key).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
});

const CHAT = "/workspace/chat/gm/chat-1";

test("a notification's address leads to its chat, thread, task or note", () => {
    expect(linkOf({ url: CHAT })).toEqual({ screen: "chat", id: "chat-1" });
    expect(linkOf({ url: `${CHAT}/thread/root-1` })).toEqual({
        screen: "chat",
        id: "chat-1",
        threadId: "root-1",
    });
    expect(linkOf({ url: "/workspace/tasks/project/3/task/57" })).toEqual({
        screen: "task",
        id: "57",
        projectId: "3",
    });
    expect(linkOf({ url: "/workspace/notes/my/9" })).toEqual({
        screen: "note",
        id: "9",
        kind: "personal",
    });
    for (const nothing of [null, {}, { url: "" }, { url: 3 }, { url: "https://example.com/x" }]) {
        expect(linkOf(nothing)).toBeNull();
    }
});

test("only what is on the screen is not shown", () => {
    expect(isOnScreen({ url: CHAT }, "/chat/chat-1")).toBe(true);
    expect(isOnScreen({ url: CHAT }, "/chat/chat-2")).toBe(false);
    expect(isOnScreen({ url: "/workspace/todo/2026-12-26/item/7" }, "/todo")).toBe(false);
    expect(isOnScreen({ url: CHAT }, "/chat/chat-1/thread/root-1")).toBe(false);
    expect(isOnScreen({ url: `${CHAT}/thread/root-1` }, "/chat/chat-1")).toBe(false);
    expect(isOnScreen({ url: `${CHAT}/thread/root-1` }, "/chat/chat-1/thread/root-1")).toBe(true);
    expect(isOnScreen({ url: "/workspace/tasks/project/3/task/57" }, "/task/57")).toBe(true);
    expect(isOnScreen({ url: "/workspace/inbox" }, "/inbox")).toBe(false);
    expect(isOnScreen(null, "/chat/chat-1")).toBe(false);
    // Asked for at this time, so shown over its own chat too.
    expect(isOnScreen({ url: CHAT, category: "message_reminder" }, "/chat/chat-1")).toBe(false);
    expect(isOnScreen({ url: CHAT, category: "chats" }, "/chat/chat-1")).toBe(true);
});

test("the server is told what is being read, in its own words", () => {
    expect(surfaceOf("/chat/chat-1")).toBe("channel:chat-1");
    expect(surfaceOf("/chat/chat-1/thread/root-1")).toBe("thread:root-1");
    expect(surfaceOf("/task/57")).toBe("task:57");
    expect(surfaceOf("/task/57/description")).toBe("task:57");
    expect(surfaceOf("/inbox")).toBe("");
    expect(surfaceOf("/")).toBe("");
});
