/** @jest-environment node */
import { type Api, ApiError } from "@shared/api";
import { createGroupFinder, findGroups } from "@shared/find-groups";

const DIRECTORY = "/api/v3/channels/directory/";
const open = (id: string, title: string, over: object = {}) => ({
    id,
    title,
    description: "",
    memberCount: 3,
    isJoined: false,
    ...over,
});

function setup(pages: unknown[], others: unknown) {
    const asked: [string, unknown][] = [];
    const sent: [string, unknown][] = [];
    const give = (answer: unknown) => {
        if (answer instanceof Error) throw answer;
        return answer;
    };
    const api = {
        get: async (path: string, query: { offset?: string }) => {
            asked.push([path, query]);
            if (path !== DIRECTORY) return give(others);
            return give(pages[Number(query.offset) / 50]);
        },
        post: async (path: string, body: unknown) => {
            sent.push([path, body]);
            return {};
        },
    } as unknown as Api;
    const me = { userId: "me", name: "Mika Lund" };
    return { finder: createGroupFinder({ api, teamId: "t", me }), asked, sent };
}

test("open groups of all pages and private ones, by name, without those one is in", async () => {
    const { finder, asked } = setup(
        [
            { results: [open("a", "Shop"), open("b", "Mine", { isJoined: true })], hasMore: true },
            { results: [open("c", "Archive", { description: "Old plans" })], hasMore: false },
        ],
        {
            results: [
                { type: "People", userId: "ben", name: "Ben", isJoined: true },
                {
                    type: "Group",
                    channelId: "p",
                    name: "Budget",
                    isPrivate: true,
                    isJoined: false,
                },
                { type: "Group", channelId: "q", name: "Board", isPrivate: true, isJoined: true },
                // An open one comes from the other list, which leaves out what cannot be joined.
                { type: "Group", channelId: "x", name: "Old", isPrivate: false, isJoined: false },
            ],
        }
    );
    const found = await finder.groups();
    expect(found.map(({ id, isPrivate, members }) => [id, isPrivate, members])).toEqual([
        ["c", false, 3],
        ["p", true, null],
        ["a", false, 3],
    ]);
    expect(asked.filter(([path]) => path === DIRECTORY).map(([, query]) => query)).toEqual([
        { team_id: "t", limit: "50", offset: "0" },
        { team_id: "t", limit: "50", offset: "50" },
    ]);
});

test("a guest, who is told of none, gets an empty list; a failure stays a failure", async () => {
    const missing = new ApiError("not-found", 404, true);
    expect(await setup([missing], { results: [] }).finder.groups()).toEqual([]);
    await expect(
        setup([new ApiError("offline")], { results: [] }).finder.groups()
    ).rejects.toThrow();
    await expect(setup([{ results: [] }], {}).finder.groups()).rejects.toThrow();
});

test("joining, and asking the owner in the words of the web", async () => {
    const { finder, sent } = setup([], null);
    await finder.join("a");
    expect(finder.asked.has("p")).toBe(false);
    await finder.ask({
        id: "p",
        name: "Budget",
        description: "",
        members: null,
        isPrivate: true,
        picture: "",
    });
    expect(finder.asked.has("p")).toBe(true);
    expect(sent[0]).toEqual(["/api/v3/channels/a/join/", {}]);
    const [path, body] = sent[1]! as [string, { item_body: { content: { text?: string }[] }[] }];
    expect(path).toBe("/api/v2/inbox/joinGMRequest/");
    expect(body).toMatchObject({
        team_id: "t",
        item_optionals: { gm_id: "p", gm_name: "Budget" },
    });
    expect(body.item_body[0]!.content.map(({ text }) => text).join("")).toBe(
        " wants to join GM - Budget."
    );
});

test("search looks in names and descriptions", () => {
    const row = (id: string, name: string, description = "") => ({
        id,
        name,
        description,
        members: 1,
        isPrivate: false,
        picture: "",
    });
    const all = [row("a", "Café"), row("b", "Shop", "The till")];
    const ids = (query: string) => findGroups(all, query).map(({ id }) => id);
    expect(ids(" CAFÉ ")).toEqual(["a"]);
    expect(ids("till")).toEqual(["b"]);
    expect(ids("")).toEqual(["a", "b"]);
});
