import { parseLink } from "@shared/links";

import { redirectSystemPath } from "@/app/+native-intent";

const uuid = "0f8b7c52-1a44-4f0e-9c5a-3f2d1b6e7a10";

test.each([
    ["https://genosai.dev/workspace/tasks/project/1/task/57", "/task/57"],
    ["https://genosai.dev/workspace/tasks/project/1", "/tasks"],
    [`https://genosai.dev/workspace/chat/gm/${uuid}`, `/chat/${uuid}`],
    [`https://genosai.dev/workspace/chat/dm/${uuid}/message/42`, `/chat/${uuid}?messageId=42`],
    [
        `https://genosai.dev/workspace/chat/pm/${uuid}/thread/7/message/9`,
        `/chat/${uuid}?threadId=7&messageId=9`,
    ],
    ["https://genosai.dev/workspace/notes/task/project/1/task/5/note/9", "/note/9"],
    ["https://genosai.dev/workspace/notes/my/12?block=abc", "/note/12"],
    ["https://GENOSAI.DEV/workspace/inbox/all", "/inbox"],
    ["genos://task/57", "/task/57"],
    ["genos-dev://inbox", "/inbox"],
    ["genos://", "/"],
])("%s opens %s", (url, route) => {
    expect(redirectSystemPath({ path: url, initial: true })).toBe(route);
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
])("%s is not followed", (url) => {
    expect(redirectSystemPath({ path: url, initial: true })).toBe("/");
});

test("an id with other characters is refused", () => {
    expect(parseLink("genos://task/a b")).toBeNull();
    expect(parseLink("genos://note/" + "a".repeat(65))).toBeNull();
});
