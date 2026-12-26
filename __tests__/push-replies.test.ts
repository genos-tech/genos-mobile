/** Answers typed in a notification that did not reach the server from there. */
import { takeReplies, tookUnsent } from "@/features/push/replies";
import type { WaitingReply } from "@/platform/push-replies";
import { ApiError } from "@shared/api";

const comment = (over: Partial<WaitingReply> = {}): WaitingReply =>
    reply({ chat: undefined, task: "42", ...over });

const reply = (over: Partial<WaitingReply> = {}): WaitingReply => ({
    id: "r1",
    chat: "c1",
    team: "t1",
    text: "Yes.\nSee https://example.com",
    at: 5,
    ...over,
});

function setup(waiting: WaitingReply[]) {
    const log: string[] = [];
    const adopted: Record<string, unknown>[] = [];
    const posted: unknown[][] = [];
    const later: WaitingReply[][] = [];
    return {
        log,
        adopted,
        posted,
        later,
        taker: {
            teamId: "t1",
            from: {
                waiting: async () => waiting,
                take: async (id: string) => void log.push(`take ${id}`),
                send: async (id: string) => void log.push(`send ${id}`),
            },
            sync: {
                adopt: async (message: { correlationId: string }) => {
                    adopted.push(message);
                    log.push(`adopt ${message.correlationId}`);
                },
                flush: async () => void log.push("flush"),
            },
            comments: {
                post: async (task: string, body: unknown[], id: string) => {
                    posted.push([task, body, id]);
                    log.push(`post ${id}`);
                },
                refused: async (task: string, text: string) =>
                    void log.push(`refused ${task} ${text}`),
                waits: (replies: WaitingReply[]) => void later.push(replies),
            },
        },
    };
}

test("one of the open team goes into the app's queue, and only then leaves its first place", async () => {
    const { taker, log, adopted } = setup([reply(), reply({ id: "r2", thread: "m1" })]);
    expect(await takeReplies(taker)).toEqual(["r1", "r2"]);
    expect(log).toEqual(["adopt r1", "take r1", "adopt r2", "take r2", "flush"]);
    expect(adopted[0]).toMatchObject({
        correlationId: "r1",
        channelId: "c1",
        parentId: null,
        bodyText: "Yes.",
        createdAt: 5,
    });
    expect(adopted[0]!.body).toHaveLength(2);
    expect(adopted[1]).toMatchObject({ parentId: "m1" });
});

test("one of another team is tried again from the phone, and stays there", async () => {
    const { taker, log } = setup([reply({ team: "t2" })]);
    await takeReplies(taker);
    expect(log).toEqual(["send r1"]);
});

test("a server that did not say the team means the open one", async () => {
    const { taker, log } = setup([reply({ team: undefined })]);
    expect(await takeReplies(taker)).toEqual(["r1"]);
    expect(log).toEqual(["adopt r1", "take r1", "flush"]);
});

test("what could not be taken in stays where it is", async () => {
    const { taker, log } = setup([reply()]);
    taker.sync.adopt = async () => {
        throw new Error("full");
    };
    await expect(takeReplies(taker)).rejects.toThrow("full");
    expect(log).toEqual([]);
});

test("with none there is nothing to send", async () => {
    const { taker, log } = setup([]);
    await takeReplies(taker);
    expect(log).toEqual([]);
});

test("one that fails while the app is open is taken at once, and then not said", async () => {
    expect(await tookUnsent("genos.reply.r1", async () => ["r1"])).toBe(true);
    // Of another team, or the phone could not keep it.
    expect(await tookUnsent("genos.reply.r1", async () => [])).toBe(false);
    expect(await tookUnsent("genos.reply.r1", () => Promise.reject(new Error("full")))).toBe(
        false
    );
    const take = jest.fn(async () => []);
    expect(await tookUnsent("another", take)).toBe(false);
    expect(take).not.toHaveBeenCalled();
});

test("a comment is sent under its id, and only then leaves the phone", async () => {
    const { taker, log, posted, later } = setup([comment()]);
    expect(await takeReplies(taker)).toEqual(["r1"]);
    expect(log).toEqual(["post r1", "take r1", "flush"]);
    expect(posted[0]![0]).toBe("42");
    expect(posted[0]![1]).toHaveLength(2);
    expect(later).toEqual([[]]);
});

test("a comment waits on the phone while there is no answer", async () => {
    for (const error of [
        new ApiError("offline", undefined, false, true),
        new ApiError("server", 500),
        new ApiError("server", 429),
        new ApiError("signed-out", 401),
        // Something between the app and Genos.
        new ApiError("forbidden", 403),
        new Error("anything"),
    ]) {
        const waiting = comment();
        const { taker, log, later } = setup([waiting]);
        taker.comments.post = () => Promise.reject(error);
        expect(await takeReplies(taker)).toEqual([]);
        expect(log).toEqual([]);
        expect(later).toEqual([[waiting]]);
    }
});

test("one that Genos does not take is handed to the task's field", async () => {
    for (const error of [
        new ApiError("not-found", 404, true),
        new ApiError("forbidden", 403, true),
        // An archived project, or words the server does not take.
        new ApiError("rejected", 409),
        new ApiError("rejected", 422),
    ]) {
        const { taker, log } = setup([comment({ text: "No." })]);
        taker.comments.post = () => Promise.reject(error);
        expect(await takeReplies(taker)).toEqual(["r1"]);
        expect(log).toEqual(["refused 42 No.", "take r1", "flush"]);
    }
});

test("one that was written and deleted since is not written again", async () => {
    const { taker, log } = setup([comment()]);
    taker.comments.post = () => Promise.reject(new ApiError("rejected", 410));
    expect(await takeReplies(taker)).toEqual(["r1"]);
    expect(log).toEqual(["take r1", "flush"]);
});

test("a comment of another team is tried again from the phone", async () => {
    const { taker, log } = setup([comment({ team: "t2" })]);
    await takeReplies(taker);
    expect(log).toEqual(["send r1"]);
});

test("two looks at once send one after the other", async () => {
    const { taker, log } = setup([comment()]);
    await Promise.all([takeReplies(taker), takeReplies(taker)]);
    expect(log).toEqual(["post r1", "take r1", "flush", "post r1", "take r1", "flush"]);
});
