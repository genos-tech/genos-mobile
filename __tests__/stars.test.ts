/** @jest-environment node */
import { ApiError, type PatchApi } from "@shared/api";
import { createStars } from "@shared/favorites";

const SETTINGS = "/api/v2/user/preferences/ui-settings/";

function server(kept: unknown) {
    const server = {
        kept,
        calls: [] as unknown[][],
        down: false,
        noStar: false,
    };
    const call = (...args: unknown[]) => {
        if (server.down) throw new ApiError("offline");
        server.calls.push(args);
    };
    const api = {
        get: async (path: string) => {
            call("get", path);
            return { ui_settings: { theme: "dark", favoriteProjectIds: server.kept } };
        },
        post: async (path: string, body: unknown) => call("post", path, body),
        patch: async (_: string, body: { favoriteProjectIds: unknown }) => {
            call("patch", _, body);
            server.kept = body.favoriteProjectIds;
        },
        delete: async (path: string, query: unknown) => {
            call("delete", path, query);
            if (server.noStar) throw new ApiError("not-found", 404, true);
        },
    } as unknown as PatchApi;
    return { server, stars: createStars({ api, teamId: "team" }) };
}

test("a project's star is added to the list that the server has now", async () => {
    const { server: at, stars } = server([4]);
    await stars.project(7, true);
    expect(at.kept).toEqual([4, 7]);
    expect(at.calls.at(-1)).toEqual(["patch", SETTINGS, { favoriteProjectIds: [4, 7] }]);
});

test("two taps at once: the second sees what the first wrote", async () => {
    const { server: at, stars } = server([]);
    await Promise.all([stars.project(1, true), stars.project(2, true)]);
    expect(at.kept).toEqual([1, 2]);
});

test("the last star taken away takes the setting away", async () => {
    const { server: at, stars } = server([7]);
    await stars.project(7, false);
    expect(at.kept).toBeNull();
});

test("nothing is written when it is as asked already, or the list cannot be read", async () => {
    const { server: at, stars } = server([7]);
    await stars.project(7, true);
    expect(at.calls).toEqual([["get", SETTINGS]]);
    at.down = true;
    await expect(stars.project(8, true)).rejects.toMatchObject({ kind: "offline" });
    expect(at.kept).toEqual([7]);
});

test("a milestone is starred and unstarred, and one without a star is not a failure", async () => {
    const { server: at, stars } = server([]);
    await stars.milestone(3, true);
    at.noStar = true;
    await stars.milestone(3, false);
    expect(at.calls).toEqual([
        ["post", "/api/v2/milestone/favorite/", { team_id: "team", milestone_id: 3 }],
        ["delete", "/api/v2/milestone/favorite/", { milestone_id: "3" }],
    ]);
});

test("in a build with no servers nothing looks saved", async () => {
    const stars = createStars({ api: null, teamId: "team" });
    await expect(stars.milestone(3, true)).rejects.toMatchObject({ kind: "offline" });
    await expect(stars.project(3, true)).rejects.toMatchObject({ kind: "offline" });
});
