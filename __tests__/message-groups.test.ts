import { joins } from "@/features/chat/message-groups";
import type { Item } from "@/features/chat/item";

const at = (minutes: number, over: object = {}) =>
    ({
        id: String(minutes),
        tsSent: new Date(Date.UTC(2026, 11, 26, 9, minutes)).toISOString(),
        sender: { userId: "ben" },
        ...over,
    }) as unknown as Item;
const unsent = (minutes: number, over: object = {}) =>
    ({
        correlationId: "u",
        createdAt: Date.UTC(2026, 11, 26, 9, minutes),
        parentId: null,
        ...over,
    }) as unknown as Item;
const mine = { sender: { userId: "me" } };

test("the same person within ten minutes", () => {
    const joined = (a: Item, b: Item, over = {}) => joins(a, b, { me: "me", kind: 1, ...over });
    expect(joined(at(0), at(9))).toBe(true);
    expect(joined(at(0), at(10))).toBe(false);
    expect(joined(at(0), at(1, mine))).toBe(false);
    // One that is still on its way is one's own.
    expect(joined(at(0, mine), unsent(1))).toBe(true);
    expect(joined(at(0), unsent(1))).toBe(false);
    // Lines that nobody wrote.
    expect(joined(at(0, { sender: null }), at(1, { sender: null }))).toBe(false);
    expect(joins(undefined, at(1), { me: "me", kind: 1 })).toBe(false);
});

test("what says itself who wrote it, on both sides of it", () => {
    for (const kind of ["oauth", "api_key", "agent"]) {
        const app = at(1, { metadata: { via: { kind } } });
        expect(joins(at(0), app, { me: "me", kind: 1 })).toBe(false);
        expect(joins(app, at(2), { me: "me", kind: 1 })).toBe(false);
    }
    const reply = at(1, { isThreadReply: true });
    expect(joins(at(0), reply, { me: "me", kind: 1 })).toBe(false);
    expect(joins(at(0, { isThreadReply: true }), reply, { me: "me", thread: true })).toBe(true);
    // The tasks in the chat of a project.
    expect(joins(at(0), at(1), { me: "me", kind: 3 })).toBe(false);
    // Not known yet what chat it is.
    expect(joins(at(0), at(1), { me: "me" })).toBe(false);
});
