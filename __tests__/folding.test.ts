/** @jest-environment node */
import { blockedSender, foldedSender, foldRuns, isOpened } from "@shared/folding";
import type { Message } from "@shared/messages";
import { groupReactions } from "@shared/reactions";

const message = (over: Partial<Message> = {}): Message => ({
    id: "m1",
    channelId: "c1",
    seq: 1,
    isThreadReply: false,
    sender: { userId: "vik", userName: "Viktor" },
    tsSent: "2026-01-01T10:00:00+00:00",
    tsUpdated: "2026-01-01T10:00:00+00:00",
    deletedAt: null,
    mentions: [],
    ...over,
});

const safety = { on: true, ids: new Set(["vik"]), list: "ready" as const };
const viktor = { id: "vik", name: "Viktor" };

it("folds a blocked person's messages in a group, not in a direct chat", () => {
    expect(foldedSender(message(), safety, 2)).toEqual(viktor);
    expect(foldedSender(message(), safety, 1)).toBeNull();
    expect(foldedSender(message({ sender: { userId: "ana" } }), safety, 2)).toBeNull();
    expect(blockedSender(message(), safety)).toEqual(viktor);
});

it("leaves a project's task card, and folds what is said in its thread", () => {
    expect(foldedSender(message({ taskId: 7 }), safety, 3)).toBeNull();
    expect(foldedSender(message({ taskId: 7, isThreadReply: true }), safety, 3)).toEqual(viktor);
});

it("uses the chat kind of the message when the chat is not known", () => {
    expect(foldedSender(message({ channelKind: 1 }), safety)).toBeNull();
});

it("folds nothing while off, and goes by the server's mark until the list is known", () => {
    expect(foldedSender(message(), { ...safety, on: false }, 2)).toBeNull();
    const early = { on: true, ids: new Set<string>(), list: "loading" as const };
    expect(foldedSender(message({ fromBlocked: true }), early, 2)).toEqual(viktor);
    // Once the list is here, an old mark on a stored message means nothing.
    const unblocked = { ...safety, ids: new Set<string>() };
    expect(foldedSender(message({ fromBlocked: true }), unblocked, 2)).toBeNull();
});

it("makes one line of what follows each other", () => {
    const at = (id: string, from: typeof viktor | null, newDay = false) => ({ id, from, newDay });
    const ana = { id: "ana", name: "Ana" };
    const runs = foldRuns([
        at("1", viktor, true),
        at("2", viktor),
        at("3", null),
        at("4", viktor),
        at("5", ana),
        at("6", ana, true),
    ]);
    expect([...runs].map(([id, run]) => [id, run.first, run.ids.length, run.name])).toEqual([
        ["1", true, 2, "Viktor"],
        ["2", false, 2, "Viktor"],
        ["4", true, 1, "Viktor"],
        ["5", true, 1, "Ana"],
        ["6", true, 1, "Ana"],
    ]);
    // A message that joins an open run is shown too.
    expect(isOpened(runs.get("2")!, new Set(["1"]))).toBe(true);
    expect(isOpened(runs.get("4")!, new Set(["1"]))).toBe(false);
});

it("leaves out a blocked person's reactions, also from the count", () => {
    const reaction = (id: string, userId: string, emoji: string) => ({
        id,
        emoji,
        user: { userId, userName: userId },
    });
    const reactions = [reaction("1", "vik", "👍"), reaction("2", "ana", "👍")];
    const only = [reaction("3", "vik", "🎉")];
    expect(
        groupReactions(message({ reactions: [...reactions, ...only] }), "me", safety.ids)
    ).toEqual([{ emoji: "👍", count: 1, mine: false, names: ["ana"] }]);
});
