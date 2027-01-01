import { assignable, mayAddTo } from "../shared/assignees";
import type { ProjectProfile } from "../shared/project-profile";

const member = (userId: string, name: string, role: string) => ({ userId, name, role });
const project = (over: Partial<ProjectProfile> = {}) =>
    ({
        name: "Kiosk",
        teamId: "team",
        archived: false,
        external: false,
        members: [member("ann", "Ann", "owner"), member("ben", "Ben", "editor")],
        ...over,
    }) as ProjectProfile;
const team = [
    { userId: "ben", name: "Ben", detail: "", external: false },
    { userId: "cat", name: "Cat", detail: "", external: false },
    { userId: "eve", name: "Eve", detail: "", external: true },
];

describe("who a task can be given to", () => {
    it("is the project first, then the rest of the team, without other teams", () => {
        const { inside, outside } = assignable(project(), team, [], "ben");
        expect(inside.map((one) => one.userId)).toEqual(["ben", "ann"]);
        expect(outside.map((one) => one.userId)).toEqual(["cat"]);
    });

    it("keeps the person themselves where the server offers them but they are no member", () => {
        const me = { userId: "zed", name: "Zed" };
        const { inside } = assignable(project(), team, [me], "zed");
        expect(inside[0]).toEqual(me);
    });

    it("is what the server offers while the project is not known, with nobody marked", () => {
        const offered = [{ userId: "ann", name: "Ann" }];
        expect(assignable(null, team, offered, "ben")).toEqual({
            inside: offered,
            outside: [],
        });
    });

    it("lets a member add, and no guest, stranger or anyone of an archived project", () => {
        expect(mayAddTo(project(), "ben")).toBe(true);
        expect(mayAddTo(project(), "cat")).toBe(false);
        expect(mayAddTo(project({ archived: true }), "ben")).toBe(false);
        expect(mayAddTo(project({ external: true }), "ben")).toBe(false);
        expect(mayAddTo(project({ members: [member("gus", "G", "guest")] as never }), "gus")).toBe(
            false
        );
    });
});
