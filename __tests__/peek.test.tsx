import { peekedPath, peekOf, firstUnread } from "@/features/peek/peek";
import type { Message } from "@shared/messages";

const said = (seq: number, userId = "ben") =>
    ({ id: `m${seq}`, seq, sender: { userId } }) as unknown as Message;

test("a row of the inbox says what to look into and where it opens", () => {
    expect(peekOf({ app: { screen: "chat", id: "c1", messageId: "m1" } }, [])).toEqual({
        peek: { kind: "chat", id: "c1", messageId: "m1" },
        path: "/chat/c1?messageId=m1",
    });
    // A link of the website counts its messages in another way.
    expect(peekOf({ app: { screen: "chat", id: "c1", messageId: "12" } }, [])!.peek).toEqual({
        kind: "chat",
        id: "c1",
        messageId: undefined,
    });
    expect(peekOf({ thread: { chatId: "c1", rootId: "r" } }, [])).toEqual({
        peek: { kind: "thread", chatId: "c1", rootId: "r" },
        path: "/chat/c1/thread/r",
    });
    expect(peekOf({ app: { screen: "task", id: "7" } }, [])!.path).toBe("/task/7");
    expect(peekOf({ app: { screen: "note", id: "3", kind: "task" } }, ["A"])!.peek).toEqual({
        kind: "note",
        id: "3",
        noteKind: "task",
        words: ["A"],
    });
    expect(peekOf({ web: "/workspace/x" }, [])).toBeNull();
    expect(peekOf({ app: { screen: "tasks" } }, [])).toBeNull();
    expect(peekOf(null, [])).toBeNull();
    expect(peekedPath("/task/7", "a:1")).toBe("/task/7?peeked=a%3A1");
    expect(peekedPath("/note/3?kind=task", "a")).toBe("/note/3?kind=task&peeked=a");
});

test("the peek starts at the first message that was not read", () => {
    // Newest first, as a room has them.
    const messages = [said(5), said(4), said(3), said(2), said(1)];
    const chat = (unreadCount: number, lastReadSeq?: number | null) => ({
        unreadCount,
        lastReadSeq,
    });
    expect(firstUnread(messages, chat(3, 2), "me")).toBe("m3");
    expect(firstUnread(messages, chat(5, null), "me")).toBe("m1");
    // Nothing unread, or a server that does not say where the reading stopped.
    expect(firstUnread(messages, chat(0, 2), "me")).toBeNull();
    expect(firstUnread(messages, chat(3), "me")).toBeNull();
    expect(firstUnread(messages, null, "me")).toBeNull();
    // What the person wrote was not unread, nor what came before it.
    expect(firstUnread([said(5), said(4, "me"), said(3)], chat(2, 1), "me")).toBe("m5");
});
