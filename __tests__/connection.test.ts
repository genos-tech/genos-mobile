import { ApiError, apiUntil, createApi, createStreams, type Transport } from "@shared/api";
import { LiveConnection, type LiveSocket } from "@shared/live";
import { serverBase } from "@shared/url";

test.each([
    ["https://api.example.com", false, "https://api.example.com"],
    ["https://api.example.com/base/", false, "https://api.example.com/base"],
    ["http://127.0.0.1:8890", true, "http://127.0.0.1:8890"],
    ["http://api.example.com", false, null],
    ["ws://api.example.com", true, null],
    ["https://user:pass@api.example.com", false, null],
    ["https://api.example.com?x=1", false, null],
    [undefined, true, null],
])("server address %s (plain allowed: %s)", (value, allowPlain, expected) => {
    expect(serverBase(value, allowPlain)).toBe(expected);
});

const reply = (status: number, body: unknown = {}) => ({ status, json: async () => body });

function api(statuses: number[], tokens: (string | null)[] = ["a", "b"]) {
    const calls: { url: string; auth: string | undefined }[] = [];
    const refused: (string | undefined)[] = [];
    let current = 0;
    const send: Transport = async (url, init) => {
        calls.push({ url, auth: init.headers.Authorization });
        return reply(statuses.shift() ?? 200, { ok: true });
    };
    const client = createApi({
        base: "https://api.example.com",
        send,
        token: async (options) => {
            if (options?.refused) {
                refused.push(options.refused);
                current += 1;
            }
            return tokens[current] ?? null;
        },
    });
    return { client, calls, refused };
}

test("a refused token is renewed once and the call repeated", async () => {
    const { client, calls, refused } = api([401, 200]);
    await expect(client.get("/x/", { since: "a+b", other: undefined })).resolves.toEqual({
        ok: true,
    });
    expect(refused).toEqual(["a"]);
    expect(calls.map((c) => c.auth)).toEqual(["Bearer a", "Bearer b"]);
    expect(calls[0]?.url).toBe("https://api.example.com/x/?since=a%2Bb");
});

test.each([
    [[401, 401], "signed-out"],
    [[403], "forbidden"],
    [[404], "not-found"],
    [[503], "server"],
    [[429], "server"],
    [[400], "rejected"],
])("answers %s end as %s", async (statuses, kind) => {
    const { client } = api([...statuses]);
    await expect(client.get("/x/")).rejects.toMatchObject({ kind });
});

test("no token or no network is offline, and nothing is sent without a token", async () => {
    const without = api([], [null]);
    await expect(without.client.get("/x/")).rejects.toMatchObject({ kind: "offline" });
    expect(without.calls).toHaveLength(0);
    const down = createApi({
        base: "https://api.example.com",
        send: async () => {
            throw new Error("no route to host");
        },
        token: async () => "a",
    });
    await expect(down.get("/x/")).rejects.toBeInstanceOf(ApiError);
});

test("a streamed answer is asked for without naming a type that the server does not list", async () => {
    const open = jest.fn(() => ({
        reply: Promise.resolve(reply(200)),
        read: async () => {},
        close: () => {},
    }));
    const token = async () => "a";
    await createStreams({ base: "https://api.example.com", open, token })("/ask/", {}).reply;
    expect(open).toHaveBeenCalledWith("https://api.example.com/ask/", {
        method: "POST",
        headers: { Accept: "*/*", Authorization: "Bearer a", "Content-Type": "application/json" },
        body: "{}",
    });
});

test("a full address is refused, so the token cannot go to another server", async () => {
    const { client, calls } = api([]);
    await expect(client.get("https://other.example/x")).rejects.toMatchObject({
        kind: "rejected",
    });
    expect(calls).toHaveLength(0);
});

function fakeSocket() {
    const handlers: {
        connect?: () => void;
        close?: () => void;
        event?: (name: string, payload: unknown) => void;
    } = {};
    const sent: [string, unknown][] = [];
    /** Sent with no answer asked for. */
    const told: [string, unknown][] = [];
    const socket: LiveSocket = {
        onConnect: (h) => void (handlers.connect = h),
        onClose: (h) => void (handlers.close = h),
        onEvent: (h) => void (handlers.event = h),
        request: async (name, payload) => {
            sent.push([name, payload]);
            return { ok: true };
        },
        send: (name, payload) => void told.push([name, payload]),
        close: jest.fn(),
    };
    return { socket, handlers, sent, told };
}

function connection() {
    const sockets: ReturnType<typeof fakeSocket>[] = [];
    const tokens: string[] = [];
    const state = { token: "a" as string | null };
    const onConnected = jest.fn();
    const onEvent = jest.fn();
    const onDropped = jest.fn();
    const onOffline = jest.fn();
    const live = new LiveConnection({
        connect: (token) => {
            tokens.push(token);
            sockets.push(fakeSocket());
            return sockets.at(-1)!.socket;
        },
        token: async () => state.token,
        onConnected,
        onDropped,
        onOffline,
        onEvent,
        random: () => 1,
    });
    const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
    return { live, sockets, tokens, state, onConnected, onDropped, onOffline, onEvent, tick };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("says each time it is connected, so what was missed can be fetched", async () => {
    const { live, sockets, onConnected, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    sockets[0]!.handlers.close!();
    await tick(1_000);
    sockets[1]!.handlers.connect!();
    expect(onConnected).toHaveBeenCalledTimes(2);
    live.stop();
});

test("waits longer after each failure, up to half a minute", async () => {
    const { live, sockets, tick } = connection();
    live.start();
    await tick();
    for (const wait of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
        const before = sockets.length;
        sockets.at(-1)!.handlers.close!();
        await tick(wait - 1);
        expect(sockets).toHaveLength(before);
        await tick(1);
        expect(sockets).toHaveLength(before + 1);
    }
    live.stop();
});

test("a short gap is not called offline, a longer one is, once", async () => {
    const { live, sockets, onDropped, onOffline, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    await tick(60_000);
    sockets[0]!.handlers.close!();
    expect(onDropped).toHaveBeenCalledTimes(1);
    await tick(1_000);
    sockets[1]!.handlers.connect!();
    await tick(60_000);
    expect(onOffline).not.toHaveBeenCalled();
    sockets[1]!.handlers.close!();
    await tick(1_000);
    sockets[2]!.handlers.close!();
    await tick(2_999);
    expect(onOffline).not.toHaveBeenCalled();
    await tick(60_000);
    expect(onOffline).toHaveBeenCalledTimes(1);
    expect(onDropped).toHaveBeenCalledTimes(2);
    live.stop();
});

test("in the background nothing is called offline", async () => {
    const { live, sockets, onDropped, onOffline, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    live.stop();
    expect(onDropped).toHaveBeenCalledTimes(1);
    await tick(60_000);
    expect(onOffline).not.toHaveBeenCalled();
});

test("coming back to the front replaces the socket, and the old one is ignored", async () => {
    const { live, sockets, onEvent, tick } = connection();
    live.start();
    await tick();
    const old = sockets[0]!;
    old.handlers.connect!();
    live.start();
    await tick();
    expect(old.socket.close).toHaveBeenCalled();
    old.handlers.event!("message.created", {});
    old.handlers.close!();
    await tick(60_000);
    expect(onEvent).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(2);
    live.stop();
});

test("a renewed token is handed to the open connection", async () => {
    const { live, sockets, state, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    await tick(20_000);
    expect(sockets[0]!.sent).toEqual([]);
    state.token = "b";
    await tick(20_000);
    expect(sockets[0]!.sent).toEqual([["rebind_token", { token: "b" }]]);
    live.stop();
});

test("a token the server did not take is offered again", async () => {
    const { live, sockets, state, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    let accept = false;
    sockets[0]!.socket.request = async (name, payload) => {
        sockets[0]!.sent.push([name, payload]);
        return { ok: accept };
    };
    state.token = "b";
    await tick(20_000);
    accept = true;
    await tick(40_000);
    expect(sockets[0]!.sent).toHaveLength(2);
    live.stop();
});

test("with no token it tries later; stopped, it stays stopped", async () => {
    const { live, sockets, state, tick } = connection();
    state.token = null;
    live.start();
    await tick();
    expect(sockets).toHaveLength(0);
    state.token = "a";
    await tick(1_000);
    expect(sockets).toHaveLength(1);
    live.stop();
    await tick(60_000);
    expect(sockets).toHaveLength(1);
    await expect(live.request("message.send", {})).resolves.toBeNull();
});

const PING = ["presence.ping", {}];

test("while connected it says the app is here, at once and then every 55 seconds", async () => {
    const { live, sockets, tick } = connection();
    live.start();
    await tick();
    expect(sockets[0]!.told).toEqual([]);
    sockets[0]!.handlers.connect!();
    expect(sockets[0]!.told).toEqual([PING]);
    await tick(54_999);
    expect(sockets[0]!.told).toHaveLength(1);
    await tick(1);
    expect(sockets[0]!.told).toEqual([PING, PING]);
    await tick(110_000);
    expect(sockets[0]!.told).toHaveLength(4);
    // No answer is waited for, so a server that does not know the event is no error.
    expect(sockets[0]!.sent).toEqual([]);
    live.stop();
});

test("it stops saying so when the connection is stopped or lost", async () => {
    const { live, sockets, tick } = connection();
    live.start();
    await tick();
    sockets[0]!.handlers.connect!();
    sockets[0]!.handlers.close!();
    await tick(1_000);
    await tick(300_000);
    expect(sockets[0]!.told).toEqual([PING]);
    sockets[1]!.handlers.connect!();
    expect(sockets[1]!.told).toEqual([PING]);
    live.stop();
    await tick(300_000);
    expect(sockets[1]!.told).toEqual([PING]);
    expect(jest.getTimerCount()).toBe(0);
});

test("a request of a sign-in that has ended does not leave under the next one", async () => {
    const { client, calls } = api([200, 200]);
    let ended = false;
    const mine = apiUntil(client, () => ended);
    await mine.get("/comments/");
    ended = true;
    await expect(mine.post("/comments/", { body: "mine" })).rejects.toMatchObject({
        kind: "signed-out",
        unsent: true,
    });
    await expect(mine.put("/task/", {})).rejects.toBeInstanceOf(ApiError);
    await expect(mine.delete("/task/")).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
});

test("a 403 gives its code, though a body can be read once only", async () => {
    let reads = 0;
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({
            status: 403,
            async json() {
                if ((reads += 1) > 1) throw new Error("already read");
                return { error: "Allow AI first.", code: "ai_consent_required" };
            },
        }),
        token: async () => "a",
    });
    await expect(api.post("/api/v2/search/", {})).rejects.toMatchObject({
        kind: "forbidden",
        code: "ai_consent_required",
    });
});
