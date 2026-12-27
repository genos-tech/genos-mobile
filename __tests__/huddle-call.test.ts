/** The one call: joining, a lost connection, being alone, another device, and the end. */
import {
    ALONE_ENDS_MS,
    createHuddleCall,
    DeviceFailed,
    type RoomEvents,
    type RoomPerson,
} from "@shared/huddle-call";
import { ApiError } from "@shared/api";
import { REACTION_MS } from "@shared/huddle-signals";
import type { SharedThing } from "@shared/huddle-things";
import {
    createHuddles,
    HuddleRefused,
    type JoinAnswer,
    type LiveHuddle,
    RING_MS,
} from "@shared/huddles";

const ME = "me";
const WANTS = { microphone: true, camera: false };
const place = (userId: string) => ({ id: `place-${userId}`, userId });

function setUp({ kind = 2, others = ["ben"] }: { kind?: number; others?: string[] } = {}) {
    const huddle = (users = others): LiveHuddle => ({
        huddleId: "h1",
        channelId: "c1",
        channelKind: kind,
        participants: users.map(place),
    });
    const live = jest.fn(async (): Promise<unknown> => ({ huddles: [huddle()] }));
    const join = jest.fn(
        async (): Promise<JoinAnswer> => ({
            huddle: huddle(),
            participantId: "p-me",
            url: "wss://media.example",
            token: "t",
        })
    );
    const stay = jest.fn(async () => {});
    const ringable = jest.fn(async () => ["clara"]);
    const ring = jest.fn(async (_huddle: string, _user: string) => {});
    const things = jest.fn(async (): Promise<SharedThing[]> => []);
    const putOn = jest.fn(async () => {});
    const takeOff = jest.fn(async () => {});
    const onHand = jest.fn();
    const sent: [string, string?][] = [];
    const huddles = createHuddles({
        server: { live, dismiss: async () => {} },
        userId: ME,
        blocked: () => new Set(),
    });
    const rooms: {
        events: RoomEvents;
        there: string[];
        left: boolean;
        mic: boolean;
        camera: boolean;
    }[] = [];
    const failing: { connect?: Error; device?: Error } = {};
    const onEnd = jest.fn();
    const onStayFailed = jest.fn();
    const call = createHuddleCall<string>({
        server: { live, join, stay, ringable, ring, things, putOn, takeOff },
        huddles,
        userId: ME,
        onEnd,
        onStayFailed,
        onHand,
        createRoom: async (events) => {
            const room = { events, there: [...others], left: false, mic: false, camera: false };
            rooms.push(room);
            const person = (id: string, isMe: boolean): RoomPerson<string> => ({
                id,
                isMe,
                speaking: false,
                micOn: isMe ? room.mic : true,
                camera: isMe && room.camera ? "picture" : null,
                screen: null,
            });
            return {
                connect: async () => {
                    if (failing.connect) throw failing.connect;
                },
                people: () => [
                    ...room.there.map((user) => person(`place-${user}`, false)),
                    person("p-me", true),
                ],
                setMicrophone: async (on) => {
                    if (failing.device) throw failing.device;
                    room.mic = on;
                },
                setCamera: async (on) => {
                    if (failing.device) throw failing.device;
                    room.camera = on;
                },
                turnCamera: async () => {},
                canSend: () => true,
                send: async (text, to) => void sent.push(to ? [text, to] : [text]),
                leave: () => {
                    room.left = true;
                },
            };
        },
    });
    const wait = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
    return {
        call,
        huddles,
        live,
        join,
        stay,
        ringable,
        ring,
        things,
        putOn,
        takeOff,
        onHand,
        sent,
        rooms,
        failing,
        onEnd,
        onStayFailed,
        wait,
        room: () => rooms.at(-1)!,
        async enter(wants = WANTS) {
            await call.enter("c1", "Design", wants);
            await wait();
        },
    };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("joins with the microphone on, and knows who is there", async () => {
    const { call, enter, room, huddles } = setUp();
    await enter();
    expect(call.get()).toMatchObject({ phase: "connected", chatName: "Design", problem: null });
    expect(call.get()!.people.map((person) => person.userId)).toEqual(["ben", ME]);
    expect(room().mic).toBe(true);
    expect(room().camera).toBe(false);
    call.leave();
    expect(call.get()).toBeNull();
    expect(room().left).toBe(true);
    // The others are still in it.
    expect(huddles.get().byChannel.get("c1")?.participants).toEqual([place("ben")]);
});

test("somebody new, whose place no event named, is asked for", async () => {
    const { call, enter, room, live } = setUp();
    await enter();
    room().there.push("clara");
    const both = ["ben", "clara"].map(place);
    live.mockResolvedValue({
        huddles: [{ huddleId: "h1", channelId: "c1", channelKind: 2, participants: both }],
    });
    room().events.onPeople();
    expect(call.get()!.people[1]!.userId).toBeNull();
    // One question for all that happens at once.
    room().events.onPeople();
    await jest.advanceTimersByTimeAsync(0);
    expect(live).toHaveBeenCalledTimes(1);
    expect(call.get()!.people[1]!.userId).toBe("clara");
});

test("a refused join says why, and the call that runs goes on", async () => {
    const { call, enter, join, room } = setUp();
    await enter();
    join.mockRejectedValue(new HuddleRefused("full"));
    await expect(call.enter("c2", "Other", WANTS)).rejects.toMatchObject({ code: "full" });
    expect(call.get()?.channelId).toBe("c1");
    expect(room().left).toBe(false);
});

test("it ended just before: starting asks once more, joining does not start a new one", async () => {
    const { call, join } = setUp();
    join.mockRejectedValueOnce(new HuddleRefused("ended"));
    await expect(call.enter("c1", "Design", WANTS)).resolves.toBe(true);
    expect(join).toHaveBeenCalledTimes(2);
    join.mockRejectedValueOnce(new HuddleRefused("ended"));
    await expect(call.enter("c1", "Design", WANTS, { onlyJoin: true })).rejects.toMatchObject({
        code: "ended",
    });
    expect(join).toHaveBeenCalledTimes(3);
});

test("left while the join was on its way: nothing opens", async () => {
    const { call, rooms, wait } = setUp();
    const entering = call.enter("c1", "Design", WANTS);
    call.leave();
    await expect(entering).resolves.toBe(false);
    await wait();
    expect(rooms).toHaveLength(0);
    expect(call.get()).toBeNull();
});

test("in a direct chat with nobody in it, the other one rings until they come", async () => {
    const { call, enter, room } = setUp({ kind: 1, others: [] });
    await enter();
    expect(call.get()).toMatchObject({ ringingUntil: Date.now() + 30_000 });
    expect(call.get()?.aloneSince).not.toBeNull();
    room().there.push("ben");
    room().events.onPeople();
    expect(call.get()).toMatchObject({ ringingUntil: null, aloneSince: null });
});

test("alone for ten minutes ends it, and Stay counts anew", async () => {
    const { call, enter, onEnd, stay, wait } = setUp({ others: [] });
    await enter();
    await wait(ALONE_ENDS_MS - 1000);
    await call.stay();
    expect(stay).toHaveBeenCalledWith("h1");
    await wait(ALONE_ENDS_MS - 1000);
    expect(onEnd).not.toHaveBeenCalled();
    await wait(1000);
    expect(onEnd).toHaveBeenCalledWith("alone");
    expect(call.get()).toBeNull();
});

test("a Stay that the server did not take keeps the old count", async () => {
    const { call, enter, onEnd, onStayFailed, stay, wait } = setUp({ others: [] });
    await enter();
    stay.mockRejectedValue(new Error("offline"));
    await wait(ALONE_ENDS_MS - 1000);
    await call.stay();
    expect(onStayFailed).toHaveBeenCalled();
    await wait(1000);
    expect(onEnd).toHaveBeenCalledWith("alone");
});

test("a lost connection comes back to the same huddle, with the microphone as it was", async () => {
    const { call, enter, room, rooms, wait } = setUp();
    await enter();
    await call.toggle("microphone");
    const joinedAt = call.get()!.joinedAt;
    room().events.onClosed("lost");
    expect(call.get()).toMatchObject({ phase: "lost", retriesStopped: false });
    await wait();
    expect(rooms).toHaveLength(2);
    expect(call.get()).toMatchObject({ phase: "connected", joinedAt });
    expect(room().mic).toBe(false);
});

test("lost for long: nothing joins by itself any more, and Rejoin does", async () => {
    const { call, enter, room, live, wait } = setUp();
    await enter();
    live.mockRejectedValue(new Error("offline"));
    room().events.onClosed("lost");
    await wait(4 * 60_000);
    expect(call.get()).toMatchObject({ phase: "lost", retriesStopped: false });
    await wait(90_000);
    expect(call.get()).toMatchObject({ phase: "lost", retriesStopped: true });
    const asked = live.mock.calls.length;
    await wait(60_000);
    expect(live).toHaveBeenCalledTimes(asked);
    live.mockResolvedValue({
        huddles: [{ huddleId: "h1", channelId: "c1", participants: [place("ben")] }],
    });
    call.rejoin();
    await wait();
    expect(call.get()).toMatchObject({ phase: "connected", retriesStopped: false });
});

test("after a longer break, a huddle that is over is not started again", async () => {
    const { enter, room, live, join, onEnd, wait } = setUp();
    await enter();
    live.mockRejectedValue(new Error("offline"));
    room().events.onClosed("lost");
    await wait(70_000);
    live.mockResolvedValue({ huddles: [] });
    join.mockClear();
    await wait(20_000);
    expect(onEnd).toHaveBeenCalledWith("ended");
    expect(join).not.toHaveBeenCalled();
});

test("asleep for long: it does not go on by itself with the microphone on", async () => {
    const { call, enter, room } = setUp();
    await enter();
    jest.setSystemTime(Date.now() + 20 * 60_000);
    room().events.onClosed("lost");
    expect(call.get()).toMatchObject({ phase: "lost", retriesStopped: true });
});

test("another device took it over: it is taken back only by a tap", async () => {
    const { call, enter, room, rooms, onEnd, wait } = setUp();
    await enter();
    room().events.onClosed("moved");
    await wait(60_000);
    expect(call.get()).toMatchObject({ phase: "moved", people: [] });
    expect(rooms).toHaveLength(1);
    expect(onEnd).not.toHaveBeenCalled();
    call.rejoin();
    await wait();
    expect(call.get()?.phase).toBe("connected");
});

test("taken out, or over for everybody", async () => {
    const one = setUp();
    await one.enter();
    one.room().events.onClosed("removed");
    expect(one.onEnd).toHaveBeenCalledWith("removed");
    const other = setUp();
    await other.enter();
    other.room().events.onClosed("ended");
    expect(other.onEnd).toHaveBeenCalledWith("ended");
});

test("a microphone that iOS refuses is said, and the call goes on", async () => {
    const { call, enter, failing } = setUp();
    failing.device = new DeviceFailed("blocked");
    await enter();
    expect(call.get()).toMatchObject({
        phase: "connected",
        problem: { device: "microphone", trouble: "blocked" },
    });
    failing.device = undefined;
    await call.toggle("microphone");
    expect(call.get()?.problem).toBeNull();
});

test("the camera is off while the app is not in front, and comes back", async () => {
    const { call, enter, room } = setUp();
    await enter({ microphone: true, camera: true });
    expect(room().camera).toBe(true);
    await call.setFront(false);
    expect(room().camera).toBe(false);
    expect(room().mic).toBe(true);
    await call.setFront(true);
    expect(room().camera).toBe(true);
    await call.toggle("camera");
    await call.setFront(false);
    await call.setFront(true);
    expect(room().camera).toBe(false);
});

test("a call in another chat ends when the new one starts", async () => {
    const { call, enter, rooms, onEnd, wait } = setUp();
    await enter();
    await call.enter("c1", "Again", WANTS);
    await wait();
    expect(rooms[0]!.left).toBe(true);
    expect(call.get()).toMatchObject({ chatName: "Again", phase: "connected" });
    expect(onEnd).not.toHaveBeenCalled();
});

describe("reactions and hands", () => {
    const HAND = '{"t":"hand","up":true}';
    const of = (call: ReturnType<typeof setUp>["call"], userId: string) =>
        call.get()!.people.find((person) => person.userId === userId)!;

    test("a reaction goes to everybody, and stands on one's face for a moment", async () => {
        const { call, enter, sent, wait } = setUp();
        await enter();
        // Who has a hand up is asked on the way in.
        expect(sent).toEqual([['{"t":"ask"}']]);
        call.react("🎉");
        expect(sent.at(-1)).toEqual(['{"t":"react","e":"🎉"}']);
        expect(of(call, ME).reaction).toBe("🎉");
        await wait(REACTION_MS - 100);
        call.react("👍");
        await wait(200);
        expect(of(call, ME).reaction).toBe("👍");
        await wait(REACTION_MS);
        expect(of(call, ME).reaction).toBeNull();
    });

    test("those of the others show, and a hand is told once", async () => {
        const { call, enter, room, onHand, wait } = setUp();
        await enter();
        const { events } = room();
        events.onMessage("place-ben", '{"t":"react","e":"❤️"}');
        events.onMessage("place-ben", HAND);
        events.onMessage("place-ben", HAND);
        expect(of(call, "ben")).toMatchObject({ reaction: "❤️", handUp: true });
        expect(onHand.mock.calls).toEqual([["ben"]]);
        await wait(REACTION_MS);
        expect(of(call, "ben")).toMatchObject({ reaction: null, handUp: true });
        events.onMessage("place-ben", '{"t":"hand","up":false}');
        expect(of(call, "ben").handUp).toBe(false);
    });

    test.each(["", "null", "[]", "7", '{"t":"react","e":"💣"}', '{"t":"hand","up":"yes"}'])(
        "%p is not one of ours",
        async (text) => {
            const { call, enter, room } = setUp();
            await enter();
            room().events.onMessage("place-ben", text);
            expect(of(call, "ben")).toMatchObject({ reaction: null, handUp: false });
        }
    );

    test("who comes later hears of a hand that is up, and one who asks too, but not each time", async () => {
        const { call, enter, room, sent } = setUp();
        await enter();
        const { events } = room();
        events.onArrived("place-clara");
        events.onMessage("place-ben", '{"t":"ask"}');
        expect(sent).toHaveLength(1);
        call.raiseHand(true);
        expect(sent.at(-1)).toEqual([HAND]);
        events.onArrived("place-clara");
        expect(sent.at(-1)).toEqual([HAND, "place-clara"]);
        events.onMessage("place-ben", '{"t":"ask"}');
        events.onMessage("place-ben", '{"t":"ask"}');
        expect(sent.filter(([, to]) => to === "place-ben")).toHaveLength(1);
    });

    test("what is said on the way in is said again: the others may not know yet who joined", async () => {
        const { call, enter, sent, room, onHand, wait } = setUp();
        await enter();
        const { events } = room();
        call.raiseHand(true);
        events.onMessage("place-ben", HAND);
        sent.length = 0;
        await wait(5000);
        expect(sent).toEqual([['{"t":"ask"}'], [HAND], ['{"t":"ask"}'], [HAND]]);
        sent.length = 0;
        await wait(20_000);
        expect(sent).toEqual([]);
        // After a break: who lowered it meanwhile has none, who did not is not told anew.
        events.onReconnecting();
        events.onReconnected();
        expect(of(call, "ben").handUp).toBe(false);
        events.onMessage("place-ben", HAND);
        expect(of(call, "ben").handUp).toBe(true);
        expect(onHand).toHaveBeenCalledTimes(1);
    });

    test("one's hand stays up through a lost connection, and goes with the call", async () => {
        const { call, enter, room, rooms, sent, wait } = setUp();
        await enter();
        room().events.onMessage("place-ben", HAND);
        call.raiseHand(true);
        room().events.onClosed("lost");
        expect(of(call, ME).handUp).toBe(true);
        expect(of(call, "ben").handUp).toBe(false);
        expect(call.get()!.canReact).toBe(false);
        sent.length = 0;
        await wait(100);
        expect(rooms).toHaveLength(2);
        expect(sent).toEqual([['{"t":"ask"}'], [HAND]]);
        expect(call.get()!.canReact).toBe(true);
        await enter();
        expect(of(call, ME).handUp).toBe(false);
    });
});

describe("ringing somebody into the call", () => {
    test("asks the server, and says until when it rings", async () => {
        const { call, enter, ring, wait } = setUp();
        await enter();
        await expect(call.ringable()).resolves.toEqual(["clara"]);
        await expect(call.ring("clara")).resolves.toBeNull();
        expect(ring).toHaveBeenCalledWith("h1", "clara");
        expect(call.get()!.rung.get("clara")).toBe(Date.now() + RING_MS);
        // In a group the line under the name goes on with the time.
        expect(call.get()!.ringingUntil).toBeNull();
        await wait();
    });

    test("a no takes it back", async () => {
        const { call, enter, ring } = setUp();
        await enter();
        ring.mockRejectedValueOnce(new ApiError("server", 429));
        await expect(call.ring("clara")).resolves.toBe("tooMany");
        ring.mockRejectedValueOnce(new ApiError("offline"));
        await expect(call.ring("clara")).resolves.toBe("failed");
        expect(call.get()!.rung.size).toBe(0);
    });

    test("the other one of a direct chat is called again", async () => {
        const { call, enter, wait } = setUp({ kind: 1, others: [] });
        await enter();
        await wait(RING_MS + 1000);
        const late = call.get()!.ringingUntil!;
        await call.ring("ben");
        expect(call.get()!.ringingUntil).toBeGreaterThan(late);
    });
});

describe("what is on the call", () => {
    const task: SharedThing = { kind: "task", id: 5, projectId: 1, sharedBy: "ben" };
    const note: SharedThing = { kind: "note", id: 6, noteType: 1, sharedBy: ME };

    test("is read on the way in, and each time the server says that the call changed", async () => {
        const { call, enter, things, huddles, wait } = setUp();
        things.mockResolvedValueOnce([task]);
        await enter();
        expect(call.get()!.things).toEqual([task]);
        const asked = things.mock.calls.length;
        things.mockResolvedValueOnce([note, task]);
        huddles.onEvent("huddle.updated", {
            huddleId: "h1",
            channelId: "c1",
            participants: [place("ben"), place(ME)],
        });
        await wait();
        expect(things).toHaveBeenCalledTimes(asked + 1);
        expect(call.get()!.things).toEqual([note, task]);
        // A server without the list, or a lost request: what is shown stays.
        things.mockRejectedValueOnce(new ApiError("offline"));
        await call.putOn(task);
        expect(call.get()!.things).toEqual([note, task]);
    });

    test("taken off it goes at once, and is back after a no", async () => {
        const { call, enter, things, takeOff } = setUp();
        things.mockResolvedValue([note, task]);
        await enter();
        takeOff.mockRejectedValueOnce(new ApiError("offline"));
        const done = call.takeOff(note);
        expect(call.get()!.things).toEqual([task]);
        await expect(done).resolves.toBe("failed");
        expect(call.get()!.things).toEqual([note, task]);
        things.mockResolvedValue([task]);
        await expect(call.takeOff(note)).resolves.toBeNull();
        expect(call.get()!.things).toEqual([task]);
    });
});

test("the microphone can be set before anybody is heard, and again in the call", async () => {
    const { call, wait, room } = setUp();
    await call.enter("c1", "Design", WANTS);
    await call.setMicrophone(false);
    await wait();
    expect(call.get()!.phase).toBe("connected");
    expect(room().mic).toBe(false);
    await call.setMicrophone(true);
    expect(room().mic).toBe(true);
});
