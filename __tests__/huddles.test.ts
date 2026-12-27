/** Which huddles run, and who calls: the rules of the web app's list and its rings. */
import { ApiError, createApi } from "@shared/api";
import { titleOfThing } from "@shared/huddle-things";
import {
    createHuddles,
    createHuddleServer,
    type LiveHuddle,
    refusalOf,
    RING_MS,
} from "@shared/huddles";

const ME = "me";
const person = (userId: string) => ({ id: `place-${userId}`, userId });
const direct = (more: Partial<LiveHuddle> = {}): LiveHuddle => ({
    huddleId: "h1",
    channelId: "c1",
    channelKind: 1,
    participants: [person("ben")],
    ...more,
});

interface Answer {
    huddles?: unknown[];
    missed?: unknown[];
    dismissed?: string[];
    quiet?: string[];
    rings?: unknown[];
}

function setUp(first: Answer = {}, blocked: string[] = []) {
    let answer = first;
    const live = jest.fn(async (): Promise<unknown> => answer);
    const dismiss = jest.fn(async () => {});
    const huddles = createHuddles({
        server: { live, dismiss },
        userId: ME,
        blocked: () => new Set(blocked),
    });
    return {
        huddles,
        live,
        dismiss,
        says: (next: Answer) => {
            answer = next;
        },
        ring: () => huddles.get().rings[0],
    };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("a server without huddles shows nothing, and is left alone for a while", async () => {
    const { huddles, live } = setUp();
    live.mockRejectedValue(new ApiError("not-found", 404));
    await huddles.refresh();
    expect(huddles.get().on).toBe(false);
    await huddles.refresh();
    expect(live).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(10 * 60_000);
    await huddles.refresh();
    expect(live).toHaveBeenCalledTimes(2);
});

test("without an answer, what is shown stays", async () => {
    const { huddles, live } = setUp({ huddles: [direct({ channelKind: 2 })] });
    await huddles.refresh();
    live.mockRejectedValue(new ApiError("offline"));
    await huddles.refresh();
    expect(huddles.get().byChannel.get("c1")?.huddleId).toBe("h1");
});

test("a huddle in a direct chat rings for 30 seconds, then it was missed", async () => {
    const { huddles, ring } = setUp({ huddles: [direct({ ageSeconds: 10 })] });
    await huddles.refresh();
    expect(ring()).toMatchObject({ callerId: "ben", state: "ringing", direct: true, live: true });
    jest.advanceTimersByTime(RING_MS - 10_000 - 1);
    expect(ring()?.state).toBe("ringing");
    jest.advanceTimersByTime(1);
    expect(ring()).toMatchObject({ state: "missed", live: true });
});

test("a huddle in a group rings for nobody", async () => {
    const { huddles, ring } = setUp({ huddles: [direct({ channelKind: 2, ageSeconds: 1 })] });
    await huddles.refresh();
    expect(huddles.get().byChannel.size).toBe(1);
    expect(ring()).toBeUndefined();
});

test("somebody who was blocked cannot call", async () => {
    const { huddles, ring } = setUp(
        {
            huddles: [direct({ ageSeconds: 1 })],
            missed: [{ huddleId: "h0", channelId: "c0", callerId: "ben" }],
            rings: [{ huddleId: "h1", ringId: "r1", callerId: "ben", ageSeconds: 1 }],
        },
        ["ben"]
    );
    await huddles.refresh();
    expect(ring()).toBeUndefined();
});

test("a call that starts asks the list, which says whether it is a quiet one", async () => {
    const { huddles, says, ring, live } = setUp();
    await huddles.refresh();
    says({ huddles: [direct({ ageSeconds: 0 })], quiet: ["h1"] });
    huddles.onEvent("huddle.started", direct());
    expect(ring()).toBeUndefined();
    await jest.advanceTimersByTimeAsync(0);
    expect(live).toHaveBeenCalledTimes(2);
    expect(ring()).toMatchObject({ state: "ringing", quiet: true });
});

test("answered on another device, the ringing ends", async () => {
    const { huddles, ring } = setUp({ huddles: [direct({ ageSeconds: 1 })] });
    await huddles.refresh();
    huddles.onEvent("huddle.updated", direct({ participants: [person("ben"), person(ME)] }));
    expect(ring()).toBeUndefined();
    // Nor does it ring again when they leave.
    huddles.onEvent("huddle.updated", direct());
    await huddles.refresh();
    expect(ring()).toBeUndefined();
});

test("the caller gives up: missed, and it cannot be joined any more", async () => {
    const { huddles, ring } = setUp({ huddles: [direct({ ageSeconds: 1 })] });
    await huddles.refresh();
    huddles.onEvent("huddle.ended", direct({ participants: [] }));
    expect(ring()).toMatchObject({ state: "missed", live: false });
    // A late word about it does not bring it back.
    huddles.onEvent("huddle.updated", direct());
    expect(huddles.get().byChannel.size).toBe(0);
});

test("declined here: it is gone, and the other devices are told", async () => {
    const { huddles, ring, dismiss } = setUp({ huddles: [direct({ ageSeconds: 1 })] });
    await huddles.refresh();
    huddles.dismiss("h1");
    expect(ring()).toBeUndefined();
    expect(dismiss).toHaveBeenCalledWith("h1");
    await huddles.refresh();
    expect(ring()).toBeUndefined();
});

test("declined on another device", async () => {
    const { huddles, ring } = setUp({ huddles: [direct({ ageSeconds: 1 })] });
    await huddles.refresh();
    huddles.onEvent("huddle.dismissed", { huddleId: "h1" });
    expect(ring()).toBeUndefined();
});

test("called into a running group huddle: once for each ring, also after leaving it", async () => {
    const group = direct({ channelKind: 2, ageSeconds: 300 });
    const rung = (ringId: string) => ({
        huddles: [group],
        dismissed: ["h1"],
        rings: [{ huddleId: "h1", ringId, callerId: "ben", ageSeconds: 2, quiet: false }],
    });
    const { huddles, ring, says } = setUp(rung("r1"));
    await huddles.refresh();
    expect(ring()).toMatchObject({ state: "ringing", direct: false });
    huddles.dismiss("h1");
    await huddles.refresh();
    expect(ring()).toBeUndefined();
    says(rung("r2"));
    huddles.onEvent("huddle.ring", { huddleId: "h1" });
    await jest.advanceTimersByTimeAsync(0);
    expect(ring()?.state).toBe("ringing");
});

test("missed calls of the last day, one for each chat, the newest", async () => {
    const { huddles } = setUp({
        missed: [
            { huddleId: "new", channelId: "c1", callerId: "ben" },
            { huddleId: "old", channelId: "c1", callerId: "ben" },
            { huddleId: "other", channelId: "c2", callerId: "clara" },
        ],
    });
    await huddles.refresh();
    expect(huddles.get().rings.map((ring) => ring.huddleId)).toEqual(["new", "other"]);
    expect(huddles.get().rings.every((ring) => ring.state === "missed" && !ring.live)).toBe(true);
});

test("an event that came while the list was on its way is newer than the list", async () => {
    const { huddles, live } = setUp();
    let answer = (_: unknown) => {};
    live.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const asked = huddles.refresh();
    const now = [person("ben"), person("clara")];
    huddles.onEvent("huddle.updated", direct({ channelKind: 2, participants: now }));
    huddles.onEvent("huddle.ended", direct({ channelId: "c2", huddleId: "h2" }));
    answer({
        huddles: [
            direct({ channelKind: 2, maxParticipants: 25, ageSeconds: 5 }),
            direct({ channelKind: 2, channelId: "c2", huddleId: "h2" }),
        ],
    });
    await asked;
    const { byChannel } = huddles.get();
    expect(byChannel.get("c1")).toMatchObject({ participants: now, maxParticipants: 25 });
    expect(byChannel.has("c2")).toBe(false);
});

test("what the server says in another shape is left out", async () => {
    const { huddles } = setUp({
        huddles: [null, 4, { huddleId: "x" }, direct({ channelKind: 2 })],
    });
    await huddles.refresh();
    huddles.onEvent("huddle.updated", null);
    huddles.onEvent("huddle.dismissed", "h1");
    expect([...huddles.get().byChannel.keys()]).toEqual(["c1"]);
});

describe("joining", () => {
    const post = jest.fn();
    const server = createHuddleServer(
        { get: jest.fn(), post, delete: jest.fn() },
        async () => "device-1"
    );
    beforeEach(() => post.mockReset());

    test("says which device it is, so that it is not told about its own call", async () => {
        post.mockResolvedValue({
            huddle: direct(),
            participantId: "p",
            url: "wss://media.example",
            token: "t",
        });
        await expect(server.join("c1")).resolves.toMatchObject({ token: "t", participantId: "p" });
        expect(post).toHaveBeenCalledWith("/api/v3/channels/c1/huddle/join/", {
            deviceId: "device-1",
        });
    });

    test("whom one can ring, and ringing one of them", async () => {
        const get = jest.fn(async () => ({ people: ["ben", 7] }));
        const asked = createHuddleServer({ get, post } as never, async () => "device-1");
        await expect(asked.ringable("h1")).resolves.toEqual(["ben"]);
        expect(get).toHaveBeenCalledWith("/api/v3/huddles/h1/ring/");
        await asked.ring("h1", "ben");
        expect(post).toHaveBeenCalledWith("/api/v3/huddles/h1/ring/", { userId: "ben" });
    });

    test("what is on the call: only what this app knows is shown", async () => {
        const task = { kind: "task", id: 5, projectId: 1, sharedBy: "ben" } as const;
        const note = { kind: "note", id: 6, noteType: 3, sharedBy: "ben" } as const;
        const items = [task, { kind: "file", id: 1, sharedBy: "ben" }, null, { id: 2 }, note];
        const api = { get: jest.fn(async () => ({ items })), post, delete: jest.fn() };
        const asked = createHuddleServer(api as never, async () => "device-1");
        await expect(asked.things("h1")).resolves.toEqual([task, note]);
        await asked.putOn("h1", task);
        expect(post).toHaveBeenCalledWith("/api/v3/huddles/h1/together/", task);
        await asked.takeOff("h1", note);
        expect(api.delete).toHaveBeenCalledWith("/api/v3/huddles/h1/together/", {}, note);
    });

    test("its title, with the access of this person", async () => {
        const get = jest.fn();
        const who = { teamId: "t1", userId: ME };
        const task = { kind: "task", id: 5, projectId: 1 } as const;
        const note = { kind: "note", id: 6, noteType: 2 } as const;
        get.mockResolvedValueOnce({ cards: [{ title: "Hours" }] });
        await expect(titleOfThing({ get }, who, task)).resolves.toBe("Hours");
        // The server leaves out one that this person cannot open.
        get.mockResolvedValueOnce({ cards: [] });
        await expect(titleOfThing({ get }, who, task)).resolves.toBeNull();
        get.mockResolvedValueOnce({ title: "Plan ", body: [] });
        await expect(titleOfThing({ get }, who, note)).resolves.toBe("Plan");
        expect(get).toHaveBeenLastCalledWith("/api/v2/note/task/single/", {
            team_id: "t1",
            user_id: ME,
            note_id: "6",
        });
        get.mockRejectedValueOnce(new ApiError("forbidden", 403));
        await expect(titleOfThing({ get }, who, note)).resolves.toBeNull();
        get.mockRejectedValueOnce(new ApiError("offline"));
        await expect(titleOfThing({ get }, who, note)).rejects.toMatchObject({ kind: "offline" });
    });

    test("an address that is no media server is not used", async () => {
        post.mockResolvedValue({ huddle: direct(), url: "https://x.example", token: "t" });
        await expect(server.join("c1")).rejects.toMatchObject({ code: "failed" });
    });

    test.each([
        [new ApiError("rejected", 409, false, false, false, "huddle_full"), "full"],
        [new ApiError("rejected", 409, false, false, false, "archived"), "archived"],
        [
            new ApiError("forbidden", 403, false, false, false, "huddle_minutes_used"),
            "minutesUsed",
        ],
        [new ApiError("forbidden", 403, false, false, false, "huddle_not_in_plan"), "notInPlan"],
        [new ApiError("forbidden", 403, false, false, false, "huddle_only_join"), "onlyJoin"],
        [
            new ApiError("forbidden", 403, false, false, false, "huddle_my_minutes_used"),
            "myMinutesUsed",
        ],
        [
            new ApiError("forbidden", 403, false, false, false, "huddle_starter_minutes_used"),
            "starterMinutesUsed",
        ],
        [new ApiError("rejected", 400), "selfChat"],
        [new ApiError("not-found", 404), "notInChat"],
        [new ApiError("server", 429), "tooManyTries"],
        [new ApiError("server", 503), "unavailable"],
        [new ApiError("server", 502), "unreachable"],
        [new ApiError("offline"), "unreachable"],
        [new Error("?"), "failed"],
    ])("%s is %s", (error, code) => expect(refusalOf(error).code).toBe(code));
});

test.each([
    ["huddle_minutes_used", { monthlyMinutes: 0, needsPlan: "core" }, "onlyJoin"],
    ["huddle_minutes_used", { monthlyMinutes: 0 }, "notInPlan"],
    ["huddle_minutes_used", { monthlyMinutes: 300 }, "minutesUsed"],
    ["huddle_total_minutes_used", { minutesOf: "you" }, "myMinutesUsed"],
    ["huddle_total_minutes_used", { minutesOf: "starter" }, "starterMinutesUsed"],
    ["huddle_total_minutes_used", {}, "minutesUsed"],
])("the server's %s with %j is %s", async (code, more, said) => {
    const answer = { error: "No.", code, ...more };
    const reply = { status: 403, json: async () => answer };
    const api = createApi({
        base: "https://api.example.com",
        send: async () => reply as never,
        token: async () => "t",
    });
    const error = await api.post("/x/", {}).catch((thrown: unknown) => thrown);
    expect(refusalOf(error).code).toBe(said);
});
