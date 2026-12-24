/** @jest-environment node */
import { type Api, ApiError } from "@shared/api";
import { createStarter, findColleagues } from "@shared/start-chat";

const member = (userId: string, userName: string, over: object = {}) => ({
    userId,
    userName,
    userEmail: `${userId}@example.com`,
    role: "",
    teamName: "Harbor",
    ...over,
});

function setup(pages: unknown[][] = [[]], answer: unknown = { channel: { id: "c9" } }) {
    const asked: Record<string, string | undefined>[] = [];
    const sent: [string, unknown][] = [];
    const api = {
        get: async (_path: string, query: Record<string, string | undefined>) => {
            asked.push(query);
            const page = asked.length - 1;
            const more = page + 1 < pages.length;
            return {
                data: { members: pages[page] },
                has_more: more,
                next_cursor: more ? `after-${page}` : null,
            };
        },
        post: async (path: string, body: unknown) => {
            sent.push([path, body]);
            return answer;
        },
    } as unknown as Api;
    return { starter: createStarter({ api, teamId: "t", userId: "me" }), asked, sent };
}

test("the people of the team, all pages, without oneself and without accounts that are gone", async () => {
    const { starter, asked } = setup([
        [member("me", "Mika Lund"), member("ben", "Ben Okafor", { role: "Front desk" })],
        [
            member("old", "Gone Person", { isDeleted: true }),
            member("eve", "Eve Guest", {
                isExternal: true,
                teamName: "Harbor",
                homeTeamName: "Lindholm",
                role: "Curator",
            }),
            { userId: 7 },
        ],
    ]);
    expect(await starter.people()).toEqual([
        { userId: "ben", name: "Ben Okafor", detail: "Front desk", external: false },
        { userId: "eve", name: "Eve Guest", detail: "Lindholm", external: true },
    ]);
    expect(asked).toEqual([
        { team_id: "t", limit: "200", cursor: undefined },
        { team_id: "t", limit: "200", cursor: "after-0" },
    ]);
});

test("an answer that is no list of people is a failure, not an empty team", async () => {
    const { starter } = setup();
    const broken = createStarter({
        api: { get: async () => ({}) } as unknown as Api,
        teamId: "t",
        userId: "me",
    });
    await expect(broken.people()).rejects.toBeInstanceOf(ApiError);
    expect(await starter.people()).toEqual([]);
});

test("a direct chat and a group are made on the server, and their id comes back", async () => {
    const { starter, sent } = setup();
    expect(await starter.direct("ben")).toBe("c9");
    expect(await starter.group("  Print shop ", true, ["ben", "ann"])).toBe("c9");
    expect(sent).toEqual([
        ["/api/v3/channels/", { kind: 1, team_id: "t", other_user_id: "ben" }],
        [
            "/api/v3/channels/",
            {
                kind: 2,
                team_id: "t",
                title: "Print shop",
                is_private: true,
                member_user_ids: ["ben", "ann"],
            },
        ],
    ]);
});

test("an answer without a chat is a failure", async () => {
    const { starter } = setup([[]], {});
    await expect(starter.direct("ben")).rejects.toBeInstanceOf(ApiError);
});

test("a person is found by any part of the name, also typed in another width or case", () => {
    const people = [
        { userId: "1", name: "Ben Okafor", detail: "", external: false },
        { userId: "2", name: "佐藤 美咲", detail: "", external: false },
        { userId: "3", name: "Ａｉｋｏ Mori", detail: "", external: false },
    ];
    const names = (query: string) => findColleagues(people, query).map((p) => p.userId);
    expect(names("  ")).toEqual(["1", "2", "3"]);
    expect(names("OKA")).toEqual(["1"]);
    expect(names("美咲")).toEqual(["2"]);
    expect(names("aiko")).toEqual(["3"]);
    expect(names("zz")).toEqual([]);
});
