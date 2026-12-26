/** @jest-environment node */
import { type Api, ApiError } from "@shared/api";
import { createThreadLinks } from "@shared/thread-links";

const PREFERENCES = "/api/v2/user/notification-preferences/";
const place = { kind: 2, chatId: "c1", rootId: "m1" };
const other = { target_type: "channel", target_id: "m1", label: "another kind with the same id" };

function setup(answers: Record<string, unknown> = {}) {
    const api = {
        get: jest.fn(async (path: string) => answers[path]),
        put: jest.fn(async (path: string, body: object) => void (answers[path] = body)),
        post: jest.fn(async (path: string) => answers[`post ${path}`]),
    };
    const links = createThreadLinks({ api: api as unknown as Api, teamId: "t", userId: "me" });
    return { api, links };
}

test("mutes and unmutes one thread, and leaves the rest of the list as it is", async () => {
    const { api, links } = setup({ [PREFERENCES]: { muted_targets: [other] } });
    expect(await links.muted("m1")).toBe(false);
    await links.mute(place, true, "Print: Which paper?");
    const mine = { target_type: "thread", target_id: "m1", chat_type: 2 };
    expect(api.put).toHaveBeenLastCalledWith(PREFERENCES, {
        muted_targets: [other, { ...mine, label: "Print: Which paper?" }],
    });
    expect(await links.muted("m1")).toBe(true);
    await links.mute(place, false, "");
    expect(api.put).toHaveBeenLastCalledWith(PREFERENCES, { muted_targets: [other] });
});

test("two changes after each other do not lose one", async () => {
    const { links } = setup({ [PREFERENCES]: { muted_targets: [] } });
    await Promise.all([
        links.mute(place, true, "a"),
        links.mute({ ...place, rootId: "m2" }, true, "b"),
    ]);
    expect([await links.muted("m1"), await links.muted("m2")]).toEqual([true, true]);
});

test("a list that cannot be read is never written over", async () => {
    const { api, links } = setup({ [PREFERENCES]: {} });
    await expect(links.mute(place, true, "")).rejects.toThrow(ApiError);
    expect(api.put).not.toHaveBeenCalled();
});

test("the thread's task and note, or nothing", async () => {
    const task = "/api/v2/task/getTaskByThreadId/";
    const none = setup({ [task]: {}, "/api/v2/note/chat/": [] }).links;
    expect(await none.task(place)).toBeNull();
    expect(await none.note(place)).toBeNull();
    const { api, links } = setup({
        [task]: [{ id: 5, displayId: "KSK-5", title: "Paper", status: { status: "Closed" } }],
        "/api/v2/note/chat/": [{ noteId: 6, title: " Samples " }],
    });
    expect(await links.task(place)).toEqual({
        id: "5",
        displayId: "KSK-5",
        title: "Paper",
        status: "Closed",
    });
    expect(api.get).toHaveBeenCalledWith(task, {
        team_id: "t",
        chat_type: "2",
        chat_id: "c1",
        thread_id: "m1",
        attachments: "meta",
    });
    expect(await links.note(place)).toEqual({ id: "6", title: "Samples" });
});

test("a note without an answer that names it was not made", async () => {
    const { links } = setup({ "post /api/v2/note/chat/": {} });
    await expect(links.addNote(place, "Samples")).rejects.toThrow(ApiError);
});

test("without a server everything is offline", async () => {
    const links = createThreadLinks({ api: null, teamId: "t", userId: "me" });
    await expect(links.muted("m1")).rejects.toMatchObject({ kind: "offline" });
});
