import { ApiError, type FileApi, type PatchApi } from "@shared/api";
import {
    canArchive,
    canEditGroup,
    canGiveAway,
    canOpenGroup,
    canSetRole,
    canTakeOut,
    createChatAdmin,
} from "@shared/chat-admin";
import type { ChatMember } from "@shared/chat-profile";
import { ChatKind } from "@shared/chats";

const person = (userId: string, role: ChatMember["role"] = "viewer"): ChatMember => ({
    userId,
    name: userId,
    picture: "",
    role,
});
/** The server says "viewer" of the owner too. */
const owner = person("owner");
const editor = person("editor", "editor");
const other = person("other", "editor");
const viewer = person("viewer");
const group = {
    kind: ChatKind.group as number,
    ownerId: "owner",
    members: [owner, editor, other, viewer] as ChatMember[] | null,
    archived: false,
    external: false,
};
const everyone = [owner, editor, other, viewer];
const names = (list: ChatMember[]) => list.map((one) => one.userId);

test("the owner and editors change a group, and nobody else", () => {
    const may = (chat: typeof group) =>
        names(everyone.filter((one) => canEditGroup(chat, one.userId)));
    expect(may(group)).toEqual(["owner", "editor", "other"]);
    expect(may({ ...group, archived: true })).toEqual([]);
    // While it is not known who is in it, nothing is offered.
    expect(may({ ...group, members: null })).toEqual([]);
    expect(may({ ...group, kind: ChatKind.people })).toEqual([]);
    expect(may({ ...group, kind: ChatKind.project })).toEqual([]);
    expect(canEditGroup(group, "stranger")).toBe(false);
});

test("a group with people of another team stays private", () => {
    expect(canOpenGroup(group, "owner")).toBe(true);
    expect(canOpenGroup({ ...group, external: true }, "owner")).toBe(false);
    expect(canEditGroup({ ...group, external: true }, "owner")).toBe(true);
});

test("a role is given to anyone but the owner and oneself", () => {
    const by = (me: string) => names(everyone.filter((one) => canSetRole(group, me, one)));
    expect(by("owner")).toEqual(["editor", "other", "viewer"]);
    expect(by("editor")).toEqual(["other", "viewer"]);
    expect(by("viewer")).toEqual([]);
    expect(canSetRole({ ...group, kind: ChatKind.people }, "owner", viewer)).toBe(false);
});

test("the owner takes out everyone else, an editor only viewers", () => {
    const by = (me: string, chat = group) =>
        names(everyone.filter((one) => canTakeOut(chat, me, one)));
    expect(by("owner")).toEqual(["editor", "other", "viewer"]);
    expect(by("editor")).toEqual(["viewer"]);
    expect(by("viewer")).toEqual([]);
    expect(by("owner", { ...group, kind: ChatKind.project })).toEqual([]);
});

test("in a chat of several people its creator does, and everyone once that account is gone", () => {
    const people = { ...group, kind: ChatKind.people };
    const by = (me: string, chat = people) =>
        names((chat.members ?? []).filter((one) => canTakeOut(chat, me, one)));
    expect(by("owner")).toEqual(["editor", "other", "viewer"]);
    // An old row can say editor there, which means nothing.
    expect(by("editor")).toEqual([]);
    expect(by("viewer", { ...people, members: [editor, viewer] })).toEqual(["editor"]);
    expect(by("stranger", { ...people, members: [editor, viewer] })).toEqual([]);
});

test("only the owner gives it away, archives and deletes it", () => {
    for (const one of everyone) {
        expect(canGiveAway(group, one.userId)).toBe(one === owner);
        expect(canArchive(group, one.userId)).toBe(one === owner);
    }
    expect(canGiveAway({ ...group, archived: true }, "owner")).toBe(false);
    expect(canArchive({ ...group, archived: true }, "owner")).toBe(true);
    expect(canArchive({ ...group, kind: ChatKind.people }, "owner")).toBe(false);
});

function use(ack: unknown = { ok: true, data: {} }) {
    const send = jest.fn(async (_name: string, _payload: unknown) => ack);
    const calls: unknown[][] = [];
    const say =
        (method: string) =>
        async (...rest: unknown[]) =>
            void calls.push([method, ...rest]);
    const api = {
        patch: say("patch"),
        post: say("post"),
        putFile: say("putFile"),
        delete: say("delete"),
    } as unknown as FileApi & PatchApi;
    const changed = jest.fn(async () => {});
    return { send, calls, changed, api, admin: createChatAdmin({ api, send, changed }) };
}

test("the changes of the form go in one message, and what is the same is not in it", async () => {
    const { admin, send, changed } = use();
    await admin.edit("c1", { title: "Design", isPrivate: false });
    const [name, payload] = send.mock.calls[0]!;
    expect(name).toBe("channel.update");
    // As it is on the wire.
    expect(JSON.parse(JSON.stringify(payload))).toEqual({
        channel_id: "c1",
        channel_kind: 2,
        title: "Design",
        is_private: false,
    });
    expect(changed).toHaveBeenCalledWith("c1", undefined);
});

test("a new owner and taking somebody out go over the live connection", async () => {
    const { admin, send } = use();
    await admin.giveTo("c1", "b");
    await admin.takeOut({ id: "c4", kind: 4 }, "b");
    expect(send.mock.calls).toEqual([
        ["channel.update", { channel_id: "c1", channel_kind: 2, owner_user_id: "b" }],
        ["channel.member.remove", { channel_id: "c4", channel_kind: 4, user_id: "b" }],
    ]);
});

test("role, picture, archive and delete are requests", async () => {
    const { admin, calls, changed } = use();
    const file = { name: "a.jpg", mime: "image/jpeg", bytes: new Uint8Array([1]) };
    await admin.setRole("c/1", "b", "editor");
    await admin.savePicture("c1", file);
    await admin.archive("c1", true);
    await admin.archive("c1", false);
    await admin.remove("c1", "hard");
    expect(calls).toEqual([
        ["patch", "/api/v3/channels/c%2F1/members/b/", { member_role: "editor" }],
        ["putFile", "/api/v3/channels/c1/profile/image/", { ...file, field: "profile_image" }],
        ["post", "/api/v3/channels/c1/archive/", {}],
        ["post", "/api/v3/channels/c1/unarchive/", {}],
        ["delete", "/api/v3/channels/c1/", { mode: "hard" }],
    ]);
    // The list of chats shows the picture, and none that is archived or deleted.
    expect(changed.mock.calls).toEqual([
        ["c/1", undefined],
        ["c1", true],
        ["c1", true],
        ["c1", true],
        ["c1", true],
    ]);
});

test.each([
    ["no connection", null, "offline"],
    ["the server says no", { ok: false, code: "BACKEND_ERROR", api_refusal: true }, "forbidden"],
    ["something before the server", { ok: false, api_refusal: false }, "rejected"],
    ["not taken", { ok: false, code: "VALIDATION_FAILED" }, "rejected"],
])("%s: it fails as a request does, and the chat is read again", async (_, ack, kind) => {
    const { admin, changed } = use(ack);
    const failed = await admin.edit("c1", { title: "x" }).catch((error: ApiError) => error);
    expect((failed as ApiError).kind).toBe(kind);
    // Nobody knows what became of one that got no answer.
    expect(changed).toHaveBeenCalledWith("c1", undefined);
});
