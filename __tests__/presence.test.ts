/** @jest-environment node */
import { createPresence } from "@shared/presence";

beforeEach(() => jest.useFakeTimers({ now: 0 }));
afterEach(() => {
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
});

function setup() {
    const presence = createPresence();
    let changes = 0;
    presence.subscribe(() => (changes += 1));
    const heard = (userId: string, status = "online") =>
        presence.onEvent("presence.changed", { userId, status, ts: "2026-01-01T00:00:00Z" });
    return { presence, heard, online: () => [...presence.get()].sort(), changes: () => changes };
}

test("a person who was heard from is online, and is gone when nothing more comes", () => {
    const { heard, online } = setup();
    heard("ben");
    heard("ann");
    expect(online()).toEqual(["ann", "ben"]);
    jest.advanceTimersByTime(60_000);
    heard("ann");
    jest.advanceTimersByTime(30_000);
    expect(online()).toEqual(["ann"]);
    jest.advanceTimersByTime(60_000);
    expect(online()).toEqual([]);
});

test("who reports in every minute stays, and nothing is drawn again for it", () => {
    const { heard, online, changes, presence } = setup();
    for (let beat = 0; beat < 5; beat += 1) {
        heard("ben");
        jest.advanceTimersByTime(60_000);
    }
    expect(online()).toEqual(["ben"]);
    expect(changes()).toBe(1);
    presence.stop();
});

test("a person who appears as offline is offline at once", () => {
    const { heard, online } = setup();
    heard("ben");
    heard("ben", "offline");
    expect(online()).toEqual([]);
});

test("what is not about somebody being there is left alone", () => {
    const { presence, online, changes } = setup();
    presence.onEvent("typing", { userId: "ben" });
    presence.onEvent("presence.changed", null);
    presence.onEvent("presence.changed", { status: "online" });
    expect(online()).toEqual([]);
    expect(changes()).toBe(0);
});

test("after stop, nothing is kept and nothing is heard", () => {
    const { presence, heard, online } = setup();
    heard("ben");
    presence.stop();
    heard("ann");
    expect(online()).toEqual([]);
});
