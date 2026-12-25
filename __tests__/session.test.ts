import { Session, SESSION_KEYS } from "@shared/session";

import { account, deferred, grant, setup, storedToken } from "./helpers/fake-session";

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

test("whoever keeps a token for longer gets one with minutes left, and nobody else renews for it", async () => {
    const { session, server, clock } = setup();
    await session.start({ ...grant, expiresIn: 30 * 60 });
    clock.now += 20 * 60_000;
    expect(await session.accessToken({ lasting: true })).toBe("a1");
    clock.now += 5 * 60_000;
    expect(await session.accessToken()).toBe("a1");
    expect(await session.accessToken({ lasting: true })).toBe("a2");
    expect(server.renewals).toBe(1);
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

test("sign-out clears the device before the server is asked", async () => {
    const { session, store, server } = setup();
    const wiper = jest.fn(async () => {});
    session.addWiper(wiper);
    await session.start(grant);
    wiper.mockClear();
    server.end = async () => {
        expect(wiper).toHaveBeenCalledTimes(1);
        expect(storedToken(store)).toBeUndefined();
        expect(store.values.has(SESSION_KEYS.account)).toBe(false);
        return "ended";
    };
    await session.signOut();
    expect(session.state).toEqual({ status: "signed-out", ended: false });
    expect(session.signOutUnconfirmed).toBe(false);
    expect(await session.accessToken()).toBeNull();
    expect(store.values.size).toBe(0);
});

test.each(["unavailable", "throws"] as const)(
    "a sign-out the server did not confirm (%s) clears the device, says so and is asked again",
    async (mode) => {
        const { session, store, server, clock } = setup();
        const wiper = jest.fn(async () => {});
        session.addWiper(wiper);
        await session.start(grant);
        wiper.mockClear();
        const end = server.end;
        server.end = async () => {
            if (mode === "throws") throw new Error("offline");
            return "unavailable";
        };
        await session.signOut();
        expect(session.state).toEqual({ status: "signed-out", ended: false });
        expect(session.signOutUnconfirmed).toBe(true);
        expect(wiper).toHaveBeenCalledTimes(1);
        expect([...store.values.keys()]).toEqual([SESSION_KEYS.ending]);

        // After a restart the token is good for ending the session, not for using it.
        const again = new Session(store, server, () => clock.now);
        await again.restore();
        expect(again.state.status).toBe("signed-out");
        expect(await again.accessToken()).toBeNull();
        server.end = end;
        await again.finishSignOut();
        expect(server.ended).toEqual(["r1"]);
        expect(server.renewals).toBe(0);
        expect(again.signOutUnconfirmed).toBe(false);
        expect(store.values.size).toBe(0);
    }
);

test("a sign-out waiting for the server survives the next sign-in and does not touch it", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    server.endAnswers = false;
    await session.signOut();
    await session.start({ ...grant, renewalToken: "s1" });
    server.endAnswers = true;
    await session.finishSignOut();
    expect(server.ended).toEqual(["r1"]);
    expect(storedToken(store)).toBe("s1");
    expect(session.state.status).toBe("signed-in");
    expect(store.values.has(SESSION_KEYS.ending)).toBe(false);
});

test("a sign-out is not asked for longer than the server keeps the session", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    server.endAnswers = false;
    await session.signOut();
    clock.now += 31 * 24 * 60 * 60 * 1000;
    server.endAnswers = true;
    await session.finishSignOut();
    expect(server.ended).toEqual([]);
    expect(session.signOutUnconfirmed).toBe(false);
    expect(store.values.size).toBe(0);
});

test("a sign-out during an earlier attempt gets its own attempt", async () => {
    const { session, server } = setup();
    await session.start(grant);
    server.endAnswers = false;
    await session.signOut();
    await session.start({ ...grant, renewalToken: "s1" });
    server.endAnswers = true;
    await Promise.all([session.finishSignOut(), session.signOut()]);
    expect([...server.ended].sort()).toEqual(["r1", "s1"]);
    expect(session.signOutUnconfirmed).toBe(false);
});

test("the server is told even when the token cannot be kept for later", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    store.failingWrites.add(SESSION_KEYS.ending);
    await session.signOut();
    expect(server.ended).toEqual(["r1"]);
    expect(store.values.size).toBe(0);
});

test("a sign-in this device cannot keep is not left open on the server", async () => {
    const { session, store, server } = setup();
    store.failingWrites.add(SESSION_KEYS.renewalToken);
    await expect(session.start(grant)).rejects.toThrow();
    expect(server.ended).toEqual(["r1"]);
    expect(session.state.status).not.toBe("signed-in");
    expect(store.values.size).toBe(0);
});

test("offline, with a key store that keeps no note: the person is told and it is tried again", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    store.failingWrites.add(SESSION_KEYS.ending);
    server.endAnswers = false;
    await session.signOut();
    expect(session.signOutUnconfirmed).toBe(true);
    expect(storedToken(store)).toBeUndefined();
    server.endAnswers = true;
    await session.finishSignOut();
    expect(server.ended).toEqual(["r1"]);
    expect(session.signOutUnconfirmed).toBe(false);
});

test("a key store that cannot be read at sign-out is asked again, and nobody comes back", async () => {
    const { session, store, server } = setup();
    await session.start(grant);
    const read = store.get;
    store.get = async () => {
        throw new Error("locked");
    };
    await session.signOut();
    expect(session.signOutUnconfirmed).toBe(true);
    expect(store.values.has(SESSION_KEYS.account)).toBe(false);
    store.get = read;
    const again = new Session(store, server);
    await again.restore();
    expect(again.state.status).toBe("signed-out");
    await again.finishSignOut();
    expect(server.ended).toEqual(["r1"]);
    expect(store.values.size).toBe(0);
});

test("a token that cannot be removed is noted once, and pushes out no other sign-out", async () => {
    const { session, store, server } = setup();
    server.endAnswers = false;
    await session.start(grant);
    await session.signOut();
    await session.start({ ...grant, renewalToken: "r2" });
    const remove = store.delete;
    store.delete = async (key) => {
        if (key === SESSION_KEYS.renewalToken) throw new Error("locked");
        return remove.call(store, key);
    };
    await session.signOut();
    for (let i = 0; i < 6; i++) await session.finishSignOut();
    const stored = JSON.parse(store.values.get(SESSION_KEYS.ending)!) as { token: string }[];
    expect(stored.map((e) => e.token)).toEqual(["r1", "r2"]);
});

test("the first answer to which team counts", async () => {
    const { session } = setup();
    await session.start({ ...grant, account: { ...account, teamId: null } });
    const seen: unknown[] = [];
    session.subscribe(() => {
        if (session.state.status === "signed-in") seen.push(session.state.account.teamId);
    });
    await Promise.all([session.confirm("t1"), session.confirm("t2")]);
    expect(seen).toEqual(["t1"]);
});

test("an account not yet accepted is still to be accepted after a restart", async () => {
    const { session, store, server } = setup();
    await session.start({ ...grant, account: { ...account, toConfirm: true } });
    const again = new Session(store, server);
    await again.restore();
    expect(again.state).toEqual({
        status: "signed-in",
        account: { ...account, toConfirm: true },
    });
    await again.confirm();
    expect(again.state).toEqual({ status: "signed-in", account });
    const after = new Session(store, server);
    await after.restore();
    expect(after.state).toEqual({ status: "signed-in", account });
});

test("the chosen team is kept, also after a restart", async () => {
    const { session, store, server } = setup();
    await session.start({ ...grant, account: { ...account, teamId: null } });
    const before = new Session(store, server);
    await before.restore();
    expect(before.state).toEqual({
        status: "signed-in",
        account: { ...account, teamId: null },
    });
    await session.confirm("t9");
    expect(session.state).toEqual({ status: "signed-in", account: { ...account, teamId: "t9" } });
    const after = new Session(store, server);
    await after.restore();
    expect(after.state).toEqual(session.state);
});

test("a team chosen while signing out changes nothing", async () => {
    const { session, store } = setup();
    await session.start({ ...grant, account: { ...account, teamId: null } });
    const choosing = session.confirm("t9");
    await session.signOut();
    await choosing;
    expect(session.state.status).toBe("signed-out");
    expect(store.values.size).toBe(0);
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
    await again.finishSignOut();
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

test("a new access token is used only after its renewal token is saved", async () => {
    const { session, store, clock } = setup();
    await session.start(grant);
    clock.now += later;
    const save = store.set;
    const gate = deferred();
    store.set = async (key, value) => {
        await gate.promise;
        await save(key, value);
    };
    let token: string | null | undefined;
    const waiting = session.accessToken().then((value) => (token = value));
    await settle();
    await settle();
    expect(token).toBeUndefined();
    gate.release();
    await waiting;
    expect(token).toBe("a2");
    expect(storedToken(store)).toBe("r2");
});

test("a renewed token that cannot be saved is not used; the stored one renews later", async () => {
    const { session, store, server, clock } = setup();
    await session.start(grant);
    store.failingWrites.add(SESSION_KEYS.renewalToken);
    clock.now += later;
    expect(await session.accessToken()).toBeNull();
    expect(session.state.status).toBe("signed-in");
    expect(storedToken(store)).toBe("r1");
    // Ending the lost one would end the session itself.
    expect(server.ended).toEqual([]);

    store.failingWrites.clear();
    const seen: string[] = [];
    const renew = server.renew;
    // The server still takes the stored one: it never saw the next one arrive.
    server.current = "r1";
    server.renew = async (token) => {
        seen.push(token);
        return renew(token);
    };
    expect(await session.accessToken()).toBe("a3");
    expect(seen).toEqual(["r1"]);
    expect(storedToken(store)).toBe("r3");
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
