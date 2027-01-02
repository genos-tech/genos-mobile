import { messageAddress, messageLink, parseLink } from "@shared/links";
import type { Message } from "@shared/messages";

import { redirectSystemPath } from "@/app/+native-intent";

jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));

const uuid = "0f8b7c52-1a44-4f0e-9c5a-3f2d1b6e7a10";

test.each([
    ["https://genosai.dev/workspace/tasks/project/1/task/57", "/task/57"],
    ["https://genosai.dev/workspace/tasks/project/1", "/project/1"],
    [`https://genosai.dev/workspace/chat/gm/${uuid}`, `/chat/${uuid}`],
    [`https://genosai.dev/workspace/chat/dm/${uuid}/message/42`, `/chat/${uuid}?messageId=42`],
    [
        `https://genosai.dev/workspace/chat/pm/${uuid}/thread/7/message/9`,
        `/chat/${uuid}?threadId=7&messageId=9`,
    ],
    ["https://genosai.dev/workspace/notes/task/project/1/task/5/note/9", "/note/9?kind=task"],
    ["https://genosai.dev/workspace/notes/chat/gm/abc/thread/4/note/9", "/note/9?kind=chat"],
    ["https://genosai.dev/workspace/notes/my/12?block=abc", "/note/12?kind=personal"],
    ["https://genosai.dev/workspace/notes/shared/12", "/note/12?kind=personal"],
    ["https://genosai.dev/workspace/notes/team/12", "/note/12?kind=personal"],
    ["https://genosai.dev/workspace/notes/folder/3", "/notes"],
    ["https://genosai.dev/workspace/tasks/project/1/task/57/comment/9", "/task/57?commentId=9"],
    ["https://genosai.dev/workspace/tasks/project/1/milestone/3", "/tasks"],
    ["https://genosai.dev/workspace/todo/2026-12-24/item/5", "/todo?id=5"],
    ["https://genosai.dev/workspace/todo/2026-12-24", "/tasks?part=todo"],
    ["https://genosai.dev/workspace/todo", "/tasks?part=todo"],
    ["https://genosai.dev/workspace/todo/2026-12-24/item/own-1", "/tasks?part=todo"],
    ["genos://todo/5", "/todo?id=5"],
    [`https://genosai.dev/workspace/chat/pm/${uuid}/thread/7/comment/9`, "/task/7?commentId=9"],
    ["https://GENOSAI.DEV/workspace/inbox/all", "/inbox"],
    ["https://genosai.dev/workspace/inbox/activities/12", "/inbox?view=updates"],
    ["https://genosai.dev/workspace/inbox/requests", "/inbox?view=updates"],
    ["https://genosai.dev/workspace/inbox/agents", "/inbox?view=agents"],
    ["https://genosai.dev/workspace/settings?tab=developer", "/settings?tab=developer"],
    ["https://genosai.dev/workspace/settings?tab=../x", "/settings"],
    [
        `https://genosai.dev/workspace/chat/gm/${uuid}/thread/${uuid}`,
        `/chat/${uuid}/thread/${uuid}`,
    ],
    [
        `https://genosai.dev/workspace/chat/gm/${uuid}/thread/${uuid}/message/${uuid}`,
        `/chat/${uuid}/thread/${uuid}?messageId=${uuid}`,
    ],
    [
        `https://genosai.dev/workspace/chat/gm/${uuid}/thread/${uuid}/message/42`,
        `/chat/${uuid}?threadId=${uuid}&messageId=42`,
    ],
    ["genos://task/57", "/task/57"],
    [`genos://chat/${uuid}?threadId=7&messageId=9`, `/chat/${uuid}?threadId=7&messageId=9`],
    ["genos://note/12?kind=task", "/note/12?kind=task"],
    ["genos-dev://inbox", "/inbox"],
    ["https://genosai.dev/workspace/genos", "/ask"],
    [`https://genosai.dev/workspace/genos?session=${uuid}`, `/ask?session=${uuid}`],
    ["genos://", "/"],
    // The token is in no route: the screen finds it where it is kept.
    ["https://genosai.dev/accept-invite?token=Ab_9-x", "/join-team"],
    ["https://genosai.dev/accept-invite/?from=mail&token=Ab_9-x", "/join-team"],
])("%s opens %s", (url, route) => {
    // A project's page is in every tab: one that opens the app says which.
    const opens = route.startsWith("/project/") ? `/(tabs)/(tasks)${route}` : route;
    expect(redirectSystemPath({ path: url, initial: true })).toBe(opens);
});

test.each([
    "https://evil.example/workspace/tasks/project/1/task/57",
    "https://genosai.dev.evil.example/workspace/inbox",
    "https://genosai.dev@evil.example/workspace/inbox",
    "http://genosai.dev/workspace/inbox",
    "javascript://genosai.dev/%0aalert(1)",
    "genos://task/..%2F..%2Fsign-in",
    "genos://task/57/delete",
    "genos://unknown",
    "genos://capture",
    "genos://todo/own-1",
    "genos://note/12",
    "genos://note/12?kind=secret",
    "https://genosai.dev/pricing",
    "https://genosai.dev/task/57",
    "https://genosai.dev/accept-invite",
    "https://genosai.dev/accept-invite?token=",
    "https://genosai.dev/accept-invite?token=a%2Fb",
    "https://genosai.dev/accept-invite/more?token=abc",
    "https://evil.example/accept-invite?token=abc",
])("%s is not followed", (url) => {
    expect(redirectSystemPath({ path: url, initial: true })).toBe("/");
});

test("a bad id in the query is left out", () => {
    expect(parseLink("genos://task/5?commentId=a/b")).toEqual({ screen: "task", id: "5" });
});

test("the project of a task or a note is kept: it tells the team", () => {
    const at = "https://genosai.dev/workspace";
    expect(parseLink(`${at}/tasks/project/3/task/57`)).toMatchObject({ projectId: "3" });
    expect(parseLink(`${at}/notes/task/project/3/note/9`)).toMatchObject({ projectId: "3" });
    expect(parseLink(`${at}/tasks/task/57`)).toEqual({ screen: "task", id: "57" });
});

test("an id with other characters is refused", () => {
    expect(parseLink("genos://task/a b")).toBeNull();
    expect(parseLink("genos://note/" + "a".repeat(65))).toBeNull();
});

test.each([
    [{ channelKind: 1 }, null, `chat/dm/${uuid}/message/m1`],
    [{}, { kind: 2 }, `chat/gm/${uuid}/message/m1`],
    [
        { channelKind: 4, isThreadReply: true, threadRootId: "r1" },
        null,
        `chat/mdm/${uuid}/thread/r1/message/m1`,
    ],
    [{ channelKind: 3, taskId: 57 }, { kind: 3, projectId: 1 }, "tasks/project/1/task/57"],
    // Its project is not known.
    [{ channelKind: 3, taskId: 57 }, null, `chat/pm/${uuid}/message/m1`],
    [{}, null, "chat"],
])("the address of a message is the web app's own: %j", (over, chat, address) => {
    const message = {
        id: "m1",
        channelId: uuid,
        seq: 42,
        isThreadReply: false,
        tsSent: "",
        tsUpdated: "",
        deletedAt: null,
        ...over,
    };
    expect(messageAddress(message as Message, chat)).toBe(
        `https://genosai.dev/workspace/${address}`
    );
});

const message = (over: Partial<Message> = {}): Message => ({
    id: "m1",
    channelId: uuid,
    isThreadReply: false,
    tsSent: "",
    tsUpdated: "",
    deletedAt: null,
    ...over,
});
const reply = (over: Partial<Message> = {}) =>
    message({ id: "m2", isThreadReply: true, threadRootId: "m1", ...over });

test.each([
    ["in the chat", message(), 2, null, "gm/CHAT/message/m1"],
    ["a reply also sent to the chat, in the chat", reply(), 2, null, "gm/CHAT/message/m2"],
    ["the thread", message(), 1, {}, "dm/CHAT/thread/m1"],
    ["a reply in its thread", reply(), 4, {}, "mdm/CHAT/thread/m1/message/m2"],
    // The website addresses a project chat's threads by the task.
    ["a task's thread", message({ taskId: 57 }), 3, { taskId: 57 }, "pm/CHAT/thread/57"],
    ["a reply to a task", reply(), 3, { taskId: 57 }, "pm/CHAT/thread/57/message/m2"],
    ["a task's card in the chat", message({ taskId: 57 }), 3, null, "pm/CHAT/message/m1"],
    ["a project chat's other thread", reply(), 3, {}, "pm/CHAT/thread/m1/message/m2"],
])("the link to copy: %s", (_, of, kind, thread, address) => {
    const link = messageLink(of as Message, { kind }, thread);
    expect(link).toBe(`https://genosai.dev/workspace/chat/${address.replaceAll("CHAT", uuid)}`);
    // The app opens what it copies.
    expect(redirectSystemPath({ path: link, initial: false })).not.toBe("/");
});
