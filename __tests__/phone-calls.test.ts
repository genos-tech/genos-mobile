/** A call answered on iOS's own call screen: that screen and the app's call stay the same. */
import { createPhoneCalls } from "@/features/huddle/phone-calls";
import type { PhoneCall, PhoneState } from "@/platform/phone-calls";
import type { Call } from "@shared/huddle-call";
import { HuddleRefused } from "@shared/huddles";

const RING: PhoneCall = {
    id: "call-1",
    stage: "rings",
    muted: false,
    presses: 0,
    huddle: "h1",
    channel: "c1",
    name: "Aoi",
    chat: "",
};
const tick = () => new Promise((done) => setImmediate(done));

function setUp({ signedIn = true, state = { sound: false } as PhoneState } = {}) {
    let hear: (state: PhoneState) => void = () => {};
    const log: string[] = [];
    const phone = {
        state: async () => state,
        onChange: (heard: typeof hear) => {
            hear = heard;
            return undefined;
        },
        joined: async (id: string) => void log.push(`joined ${id}`),
        left: async (id: string, failed: boolean) =>
            void log.push(`left ${id}${failed ? " failed" : ""}`),
        mute: async (id: string, muted: boolean) =>
            void log.push(`${muted ? "mute" : "unmute"} ${id}`),
    };
    const sound = {
        hold: async () => void log.push("hold"),
        given: async () => void log.push("given"),
        taken: async () => void log.push("taken"),
        free: async () => void log.push("free"),
    };
    let now: Partial<Call> | null = null;
    const listeners = new Set<() => void>();
    /** The app's call, as `createHuddleCall` tells of it. */
    const put = (next: Partial<Call> | null) => {
        now = next && { channelId: "c1", people: [], problem: null, ...next };
        listeners.forEach((listener) => listener());
    };
    const connected = (micOn: boolean, more: Partial<Call> = {}) =>
        put({ phase: "connected", people: [{ isMe: true, micOn } as any], ...more });
    const call = {
        get: () => now,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        enter: jest.fn(async (..._: unknown[]) => {
            put({ phase: "connecting" });
            return true;
        }),
        leave: jest.fn(() => put(null)),
        setMicrophone: jest.fn(async (_: boolean) => {}),
    };
    const open = jest.fn(async () => (signedIn ? (call as any) : null));
    const onRefused = jest.fn();
    const onDeclined = jest.fn();
    const calls = createPhoneCalls({ phone, sound, open, onRefused, onDeclined });
    calls.start();
    return {
        calls,
        call,
        log,
        open,
        onRefused,
        onDeclined,
        put,
        connected,
        listeners,
        async say(ring: Partial<PhoneCall> | null, more: Partial<PhoneState> = {}) {
            hear({ sound: false, ...more, ...(ring && { call: { ...RING, ...ring } }) });
            await tick();
        },
    };
}

test("an answered call is joined, and iOS is told once it is", async () => {
    const { calls, call, log, say, connected } = setUp();
    await say({});
    expect(calls.ringing()).toBe("h1");
    expect(call.enter).not.toHaveBeenCalled();
    await say({ stage: "answered" });
    expect(calls.ringing()).toBeNull();
    // Never a new huddle, when the caller has given up meanwhile.
    expect(call.enter).toHaveBeenCalledWith(
        "c1",
        "Aoi",
        { microphone: true, camera: false },
        { onlyJoin: true }
    );
    expect(log).toEqual(["hold"]);
    connected(false);
    expect(log).toEqual(["hold", "joined call-1"]);
    // The microphone comes on by itself: no word of that.
    connected(true);
    await say({ stage: "connected" }, { sound: true });
    expect(log).toEqual(["hold", "joined call-1", "given"]);
    expect(calls.answered()).toBe("call-1");
    expect(call.enter).toHaveBeenCalledTimes(1);
});

test("one that was answered before the app ran is joined too", async () => {
    const { call, log } = setUp({
        state: { sound: true, call: { ...RING, stage: "answered", chat: "Design", muted: true } },
    });
    await tick();
    expect(call.enter.mock.calls[0]!.slice(1, 3)).toEqual([
        "Design",
        { microphone: false, camera: false },
    ]);
    // iOS gave the sound already.
    expect(log).toEqual(["hold", "given"]);
});

test("hung up on the call screen, the app leaves", async () => {
    const { call, calls, log, say, connected, listeners } = setUp();
    await say({ stage: "answered" });
    connected(true);
    await say(null);
    expect(call.leave).toHaveBeenCalledTimes(1);
    expect(calls.answered()).toBeNull();
    expect(log.slice(-1)).toEqual(["free"]);
    expect(log.join()).not.toContain("left");
    expect(listeners.size).toBe(0);
});

test("hung up while it still joins, nothing stays open", async () => {
    const { call, say, put } = setUp();
    let go = (_: boolean) => {};
    call.enter.mockImplementationOnce(() => new Promise<boolean>((done) => (go = done)));
    await say({ stage: "answered" });
    await say(null);
    put({ phase: "connecting" });
    go(true);
    await tick();
    expect(call.leave).toHaveBeenCalled();
    expect(call.get()).toBeNull();
});

test.each([
    ["left in the app, or over", null],
    ["taken over by another device", { phase: "moved" as const }],
    ["another call in the app", { phase: "connected" as const, channelId: "c2" }],
])("%s, the call screen goes", async (_, next) => {
    const { log, say, connected, put, call } = setUp();
    await say({ stage: "answered" });
    connected(true);
    put(next);
    await tick();
    expect(log.slice(-2).sort()).toEqual(["free", "left call-1"]);
    await say(null);
    expect(call.leave).not.toHaveBeenCalled();
});

test("one that cannot be joined fails there, and the app says why", async () => {
    const { call, log, say, onRefused } = setUp();
    const refused = new HuddleRefused("ended");
    call.enter.mockRejectedValueOnce(refused);
    await say({ stage: "answered" });
    expect(log.sort()).toEqual(["free", "hold", "left call-1 failed"]);
    expect(onRefused).toHaveBeenCalledWith(refused);
    // iOS may repeat how it stands.
    await say({ stage: "answered" });
    expect(call.enter).toHaveBeenCalledTimes(1);
});

test("with nobody signed in there is nothing to join", async () => {
    const { call, log, say } = setUp({ signedIn: false });
    await say({ stage: "answered" });
    expect(log.sort()).toEqual(["free", "left call-1 failed"]);
    expect(call.enter).not.toHaveBeenCalled();
});

test("the microphone is the same on both, whoever turns it", async () => {
    const { call, log, say, connected } = setUp();
    await say({ stage: "answered" });
    connected(true);
    log.length = 0;
    // In the app.
    connected(false);
    connected(false);
    expect(log).toEqual(["mute call-1"]);
    // What iOS then says is no press.
    await say({ stage: "connected", muted: true });
    expect(call.setMicrophone).not.toHaveBeenCalled();
    // On the call screen. Somebody speaks before it is done.
    await say({ stage: "connected", muted: false, presses: 1 });
    expect(call.setMicrophone.mock.calls).toEqual([[true]]);
    connected(false);
    connected(true);
    expect(log).toEqual(["mute call-1"]);
});

test("muted in the app before a lost connection, and on again after it", async () => {
    const { log, say, connected, put } = setUp();
    await say({ stage: "answered" });
    connected(true);
    connected(false);
    put({ phase: "lost" });
    connected(false);
    log.length = 0;
    connected(true);
    expect(log).toEqual(["unmute call-1"]);
});

test("the sound goes back only when iOS has taken it, also after the call", async () => {
    const { log, say, connected, call } = setUp();
    await say({ stage: "answered" });
    connected(true);
    await say({ stage: "connected" }, { sound: true });
    log.length = 0;
    await say(null, { sound: true });
    expect(call.leave).toHaveBeenCalled();
    expect(log).toEqual([]);
    await say(null);
    expect(log).toEqual(["taken", "free"]);
    // Another call of the app has nothing to do with it.
    await say(null, { sound: true });
    expect(log).toEqual(["taken", "free"]);
});

test("a call of another app takes the sound for a while", async () => {
    const { log, say, connected } = setUp();
    await say({ stage: "answered" });
    connected(true);
    await say({ stage: "connected" }, { sound: true });
    log.length = 0;
    await say({ stage: "connected" });
    await say({ stage: "connected" }, { sound: true });
    expect(log).toEqual(["taken", "given"]);
});

test("a microphone that iOS does not give is shown as off", async () => {
    const { log, say, connected } = setUp();
    await say({ stage: "answered" });
    connected(false, { problem: { device: "microphone", trouble: "blocked" } });
    expect(log.slice(-1)).toEqual(["mute call-1"]);
});

test("a lost connection turns nothing off on the call screen", async () => {
    const { log, say, connected, put } = setUp();
    await say({ stage: "answered" });
    connected(true);
    log.length = 0;
    put({ phase: "lost" });
    connected(false);
    connected(true);
    expect(log).toEqual([]);
});

test("one that was declined there does not ring on in the app", async () => {
    const { calls, onDeclined, say } = setUp();
    const heard = jest.fn();
    calls.subscribe(heard);
    await say({});
    await say(null, { declined: "h1" });
    await say(null, { declined: "h1", sound: false });
    expect(onDeclined.mock.calls).toEqual([["h1"]]);
    expect(heard).toHaveBeenCalled();
});
