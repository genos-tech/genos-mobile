import { en } from "@/i18n/en";
import { activityRow } from "@shared/inbox-row";
import { toFeed, FeedType, Surface } from "@shared/inbox-server";
import { createTaskServer } from "@shared/task-server";
import { viaApp, writtenBy } from "@shared/via-app";

import { activity } from "./helpers/inbox";

test("only the names the server gives have a mark", () => {
    expect(viaApp({ kind: "oauth", app: "claude" })).toBe("claude");
    expect(viaApp({ kind: "api_key", app: "chatgpt" })).toBe("chatgpt");
    expect(viaApp({ kind: "api_key", app: "cursor" })).toBe("cursor");
    expect(viaApp({ kind: "oauth", app: "windsurf" })).toBe("windsurf");
    for (const via of [
        undefined,
        null,
        "claude",
        { app: "claude" },
        { kind: "app", app: "claude" },
        { kind: "agent" },
        { kind: "oauth" },
        { kind: "oauth", app: "Claude" },
        { kind: "oauth", app: "claude " },
        { kind: "oauth", app: "claude-evil" },
        { kind: "oauth", app: {} },
    ]) {
        expect(viaApp(via)).toBeUndefined();
    }
    expect(writtenBy({ via: { kind: "oauth", app: "claude" } })).toBe("claude");
    expect(writtenBy(undefined)).toBeUndefined();
});

test("a notice of what the person's app did stands under the app's mark, or the plain sign", () => {
    const notice = (meta: Record<string, unknown>) =>
        activityRow(
            toFeed(
                activity("a", {
                    activityType: FeedType.app,
                    surfaceType: Surface.app,
                    message: null,
                    meta: { verb: "created", kind: "task", ...meta },
                })
            )!,
            en.inbox.words,
            en.chats.row,
            { name: () => null, ofProject: () => null },
            "me"
        ).picture;
    expect(notice({ app: "Claude", appFamily: "claude" })).toEqual({ ai: "claude" });
    expect(notice({ app: "ChatGPT", appFamily: "chatgpt" })).toEqual({ ai: "chatgpt" });
    // What it calls itself earns nothing.
    expect(notice({ app: "Claude" })).toBe("app");
    expect(notice({ app: "Claude", appFamily: "CLAUDE" })).toBe("app");
});

test("a task comment says which app wrote it, and a person's says nothing", async () => {
    const comment = (commentId: number, via?: unknown) => ({
        commentId,
        senderId: "ben",
        senderName: "Ben Okafor",
        commentBody: [],
        tsSent: "2026-12-26T00:00:00Z",
        ...(via !== undefined && { via }),
    });
    const api = {
        get: async () => [
            comment(1, { kind: "oauth", app: "claude" }),
            comment(2),
            comment(3, { kind: "app" }),
        ],
    };
    const server = createTaskServer(api as never, "team", "me");
    const read = await server.comments("7");
    expect(read.map((one) => one.app)).toEqual(["claude", undefined, undefined]);
    expect(read[1]).not.toHaveProperty("app");
});
