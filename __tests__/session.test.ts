import { Session, SESSION_KEYS } from "@shared/session";

import { deferred, grant, setup, storedToken } from "./helpers/fake-session";

/** Lets the queued store writes and pending promises run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const later = 300_000;

test("sign-in keeps the renewal token in the key store and the access token only in memory", async () => {
    const { session, store } = setup();
    await session.start(grant);
    expect(session.state).toEqual({ status: "signed-in", account: grant.account });
    expect(await session.accessToken()).toBe("a1");
    expect(storedToken(store)).toBe("r1");
    expect([...store.values.values()].join(" ")).not.toContain("a1");
});

test("many requests that need a token cause one renewal, and the new token is saved", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    clock.now += later;
    const tokens = await Promise.all([1, 2, 3, 4].map(() => session.accessToken()));
    expect(tokens).toEqual(["a2", "a2", "a2", "a2"]);
    expect(server.renewals).toBe(1);
    expect(storedToken(store)).toBe("r2");
});

test("requests refused together renew once; a later one gets the token already renewed", async () => {
    const { session, server } = setup();
    await session.start(grant);
    const both = await Promise.all([
        session.accessToken({ refused: "a1" }),
        session.accessToken({ refused: "a1" }),
    ]);
    expect(both).toEqual(["a2", "a2"]);
    expect(await session.accessToken({ refused: "a1" })).toBe("a2");
    expect(server.renewals).toBe(1);
});

test("a restart keeps the person signed in without a network", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    server.mode = "throws";
    const again = new Session(store, server);
    await again.restore();
    expect(again.state).toEqual({ status: "signed-in", account: grant.account });
    expect(server.renewals).toBe(0);
    expect(await again.accessToken()).toBeNull();
    expect(again.state.status).toBe("signed-in");
});

test.each(["unavailable", "throws"] as const)(
    "a renewal that is %s signs nobody out",
    async (mode) => {
        const { session, store, server, clock } = setup();
        await session.start(grant);
        clock.now += later;
        server.mode = mode;
        expect(await session.accessToken()).toBeNull();
        expect(session.state.status).toBe("signed-in");
        expect(storedToken(store)).toBe("r1");
        server.mode = "renewed";
        expect(await session.accessToken()).toBe("a2");
    }
);

test("when the server ends the session, the device is cleared", async () => {
    const { session, store, server, clock } = setup();
    const wiper = jest.fn(async () => {});
    session.addWiper(wiper);
    await session.start(grant);
    wiper.mockClear();
    clock.now += later;
    server.mode = "ended";
    expect(await session.accessToken()).toBeNull();
    expect(session.state).toEqual({ status: "signed-out", ended: true });
    expect(store.values.size).toBe(0);
    expect(wiper).toHaveBeenCalledTimes(1);
});

test("sign-out clears the device and tells the server, also with an unreachable server", async () => {
    const { session, store, server } = setup();
    const wiper = jest.fn(async () => {});
    session.addWiper(wiper);
    await session.start(grant);
    wiper.mockClear();
    server.end = async () => {
        throw new Error("offline");
    };
    await session.signOut();
    expect(session.state).toEqual({ status: "signed-out", ended: false });
    expect(await session.accessToken()).toBeNull();
    expect(store.values.size).toBe(0);
    expect(wiper).toHaveBeenCalledTimes(1);
});

test("a renewal answered after sign-out saves nothing and ends the new token", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    clock.now += later;
    const gate = deferred();
    server.gate = gate.promise;
    const waiting = session.accessToken();
    await settle();
    await session.signOut();
    gate.release();
    expect(await waiting).toBeNull();
    expect(store.values.size).toBe(0);
    expect(server.ended).toEqual(["r1", "r2"]);
    expect(session.state.status).toBe("signed-out");
});

test("a late answer for the last account does not touch the next one", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    clock.now += later;
    const gate = deferred();
    server.gate = gate.promise;
    const waiting = session.accessToken();
    await settle();
    await session.start({ ...grant, accessToken: "b1", renewalToken: "s1" });
    server.mode = "ended";
    gate.release();
    expect(await waiting).toBeNull();
    expect(session.state.status).toBe("signed-in");
    expect(storedToken(store)).toBe("s1");
    expect(await session.accessToken()).toBe("b1");
});

test("a clearing that failed is finished at the next start", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    store.failing.add(SESSION_KEYS.renewalToken);
    await session.signOut();
    expect(store.values.has(SESSION_KEYS.wipePending)).toBe(true);

    store.failing.clear();
    const again = new Session(store, server);
    const wiper = jest.fn(async () => {});
    again.addWiper(wiper);
    await again.restore();
    expect(again.state.status).toBe("signed-out");
    expect(store.values.size).toBe(0);
    expect(wiper).toHaveBeenCalled();
});

test("a failing wiper is run again at the next start", async () => {
    const { session, store, server } = setup();
    let fail = false;
    const wiper = jest.fn(async () => {
        if (fail) throw new Error("busy");
    });
    session.addWiper(wiper);
    await session.start(grant);
    fail = true;
    await session.signOut();
    fail = false;
    const again = new Session(store, server);
    again.addWiper(wiper);
    wiper.mockClear();
    await again.restore();
    expect(wiper).toHaveBeenCalledTimes(1);
    expect(store.values.size).toBe(0);
});

test.each([
    ["half a session", [[SESSION_KEYS.renewalToken, "r1"]]],
    [
        "an unreadable account",
        [
            [SESSION_KEYS.renewalToken, "r1"],
            [SESSION_KEYS.account, "{not json"],
        ],
    ],
] as const)("%s is cleared, not used", async (_, entries) => {
    const { session, store } = setup();
    for (const [key, value] of entries) store.values.set(key, value);
    await session.restore();
    expect(session.state.status).toBe("signed-out");
    expect(store.values.size).toBe(0);
});

test("a fresh install discards what an earlier one left in the key store", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    const reinstalled = new Session(store, server);
    await reinstalled.discard();
    await reinstalled.restore();
    expect(reinstalled.state.status).toBe("signed-out");
    expect(store.values.size).toBe(0);
    expect(server.ended).toEqual([]);
});

test("subscribers hear every change", async () => {
    const { session } = setup();
    const seen: string[] = [];
    const stop = session.subscribe(() => seen.push(session.state.status));
    await session.start(grant);
    await session.signOut();
    stop();
    await session.start(grant);
    expect(seen).toEqual(["signed-in", "signed-out"]);
});

test("an old renewal finishing late does not allow two renewals at once", async () => {
    const { session, server, clock } = setup();
    await session.start(grant);
    clock.now += later;
    const first = deferred();
    server.gate = first.promise;
    const old = session.accessToken();
    await settle();
    await session.start({ ...grant, renewalToken: "s1" });
    server.current = "s1";
    clock.now += later;
    const second = deferred();
    server.gate = second.promise;
    const one = session.accessToken();
    await settle();
    first.release();
    await old;
    const two = session.accessToken();
    await settle();
    second.release();
    expect(await two).toBe(await one);
    expect(server.renewals).toBe(2);
});

test("a clearing that keeps failing never brings the signed-out person back", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    store.failing.add(SESSION_KEYS.renewalToken);
    store.failing.add(SESSION_KEYS.account);
    await session.signOut();
    const again = new Session(store, server);
    await again.restore();
    expect(again.state.status).toBe("signed-out");
});

test("sign-out clears the device even when the clearing mark cannot be written", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    store.failingWrites.add(SESSION_KEYS.wipePending);
    await session.signOut();
    expect(store.values.size).toBe(0);
    expect(server.ended).toEqual(["r1"]);
});

test("a sign-in is refused while an earlier account's data cannot be removed", async () => {
    const { session, store } = setup();
    let fail = true;
    session.addWiper(async () => {
        if (fail) throw new Error("busy");
    });
    await expect(session.start(grant)).rejects.toThrow();
    expect(session.state.status).not.toBe("signed-in");
    expect(storedToken(store)).toBeUndefined();
    fail = false;
    await session.start(grant);
    expect(session.state.status).toBe("signed-in");
    expect(store.values.has(SESSION_KEYS.wipePending)).toBe(false);
});

test("a renewed token that cannot be saved is used from memory, not the used one", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    store.failingWrites.add(SESSION_KEYS.renewalToken);
    clock.now += later;
    expect(await session.accessToken()).toBe("a2");
    clock.now += later;
    expect(await session.accessToken()).toBe("a3");
    store.failingWrites.clear();
    clock.now += later;
    expect(await session.accessToken()).toBe("a4");
    expect(storedToken(store)).toBe("r4");
    expect(server.ended).toEqual([]);
});

test("a key store that cannot be read gives no token and signs nobody out", async () => {
    const { session, store, clock } = setup();
    await session.start(grant);
    clock.now += later;
    store.get = async () => {
        throw new Error("locked");
    };
    await expect(session.accessToken()).resolves.toBeNull();
    expect(session.state.status).toBe("signed-in");
});
