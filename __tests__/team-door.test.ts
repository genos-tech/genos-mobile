/** @jest-environment node */
import { type Api, ApiError } from "@shared/api";
import { createTeamDoor, namePart, readEntry, teamEmail } from "@shared/team-door";

const ID = "5f0c8a52-93b7-4f0e-9a53-0d6c2b1e7f48";
const none = (status: number) => new ApiError("not-found", status);
const said = (status: number, code?: string) =>
    new ApiError("server", status, true, false, false, code);

function setup(answers: Record<string, unknown>) {
    const sent: [string, unknown][] = [];
    const reply = async (path: string, what: unknown) => {
        sent.push([path, what]);
        const answer = answers[path];
        if (answer instanceof Error) throw answer;
        return answer ?? null;
    };
    const api = { get: reply, post: reply } as unknown as Api;
    const door = createTeamDoor(api, { userId: "u1", name: "Mika" }, () => "x7k2qp");
    return { door, sent };
}

test.each([
    [ID, { kind: "team", id: ID }],
    [`  ${ID.toUpperCase()}\n`, { kind: "team", id: ID }],
    ["https://genosai.dev/accept-invite?token=a%2Bb", { kind: "invitation", token: "a+b" }],
    [
        "https://genosai.dev/accept-invite/?lang=ja&token=abc#x",
        { kind: "invitation", token: "abc" },
    ],
    ["https://genosai.dev/accept-invite", null],
    ["https://genosai.dev/accept-invite?token=%E0%A4%A", null],
    ["https://genosai.dev/signin?token=abc", null],
    ["Kiosk Works", null],
    ["", null],
])("what was put in: %s", (text, read) => expect(readEntry(text)).toEqual(read));

test("the name of the first workspace", () => {
    expect(namePart("  Mika   Lund ")).toBe("Mika Lund");
    expect(namePart("mika@example.com")).toBe("");
    expect(namePart("👩‍🚀".repeat(3))).toBe("👩‍🚀".repeat(3));
    expect([...namePart("佐".repeat(50))]).toHaveLength(30);
});

test("the address of a team", () => {
    expect(teamEmail("Café Kiosk!", "x")).toBe("cafe-kiosk-x@teams.genosai.dev");
    expect(teamEmail("佐藤デザイン事務所", "x")).toBe("team-x@teams.genosai.dev");
});

describe("asking to join", () => {
    const team = { id: ID, name: "Kiosk Works" };
    const NEW = "/api/v2/team/join/requests/";
    const OLD = "/api/v2/inbox/joinTeamRequest/";

    test("goes to the new route, and to the old one only when that is not there", async () => {
        const now = setup({ [NEW]: { created: true } });
        expect(await now.door.ask(team)).toBe("asked");
        expect(now.sent).toEqual([[NEW, { team_id: ID }]]);

        const before = setup({ [NEW]: none(404) });
        expect(await before.door.ask(team)).toBe("asked");
        expect(before.sent.map(([path]) => path)).toEqual([NEW, OLD]);
        expect(before.sent[1]![1]).toMatchObject({
            team_id: ID,
            item_optionals: { team_name: "Kiosk Works" },
        });
    });

    test("a team that is gone is not asked by the old way", async () => {
        const { door, sent } = setup({ [NEW]: said(404) });
        await expect(door.ask(team)).rejects.toThrow();
        expect(sent).toHaveLength(1);
    });

    test("a member already", async () => {
        expect(await setup({ [NEW]: said(409, "member") }).door.ask(team)).toBe("member");
    });

    test("the list: only what is known, and null when the server has none", async () => {
        const row = (teamId: string, status: string) => ({ teamId, teamName: teamId, status });
        const { door } = setup({
            [NEW]: { requests: [row("a", "waiting"), row("b", "declined"), row("c", "other")] },
        });
        expect(await door.requests()).toEqual([
            { teamId: "a", name: "a", state: "waiting" },
            { teamId: "b", name: "b", state: "declined" },
        ]);
        expect(await setup({ [NEW]: none(404) }).door.requests()).toBeNull();
        await expect(setup({ [NEW]: said(500) }).door.requests()).rejects.toThrow();
    });
});

test("a workspace of one's own: made, or why not", async () => {
    const START = "/api/v2/team/start/";
    const start = (answer: unknown) => setup({ [START]: answer }).door.start("Mika's workspace");
    expect(await start({ teamDetails: { teamId: "t9" } })).toEqual({
        kind: "created",
        teamId: "t9",
    });
    expect(await start(said(409, "had_team"))).toEqual({ kind: "refused", reason: "had_team" });
    expect(await start(said(409, "new-word"))).toEqual({ kind: "refused", reason: "unknown" });
    expect(await start(none(404))).toEqual({ kind: "refused", reason: "unknown" });
    await expect(start(said(500))).rejects.toThrow();
    await expect(start({})).rejects.toThrow();
});

test("creating: the sample data is left out when off, and a refused name is no failure", async () => {
    const CREATE = "/api/v2/team/create/";
    const { door, sent } = setup({ [CREATE]: { teamDetails: { teamId: "t9" } } });
    expect(await door.create("Kiosk Works", true)).toBe("t9");
    expect(await door.create("Kiosk Works", false)).toBe("t9");
    expect(sent.map(([, body]) => Object.keys(body as object).includes("with_starter"))).toEqual([
        true,
        false,
    ]);
    expect(await setup({ [CREATE]: said(400, "unique") }).door.create("Taken", true)).toBeNull();
    await expect(setup({ [CREATE]: said(500) }).door.create("X", true)).rejects.toThrow();
});

test("an invitation: what it is for, taken, or over", async () => {
    const PREVIEW = "/api/v2/team/invite/preview/";
    const ACCEPT = "/api/v2/team/invite/accept/";
    const valid = { valid: true, team_name: "Kiosk Works", invited_email: "mika@example.com" };
    const { door } = setup({ [PREVIEW]: valid, [ACCEPT]: { team_id: "t7" } });
    const invitation = (await door.invitation("abc"))!;
    expect(invitation).toEqual({ token: "abc", name: "Kiosk Works", email: "mika@example.com" });
    expect(await door.accept(invitation)).toBe("t7");
    const over = setup({ [PREVIEW]: { valid: false, status: "expired" }, [ACCEPT]: said(400) });
    expect(await over.door.invitation("abc")).toBeNull();
    expect(await over.door.accept(invitation)).toBeNull();
});

test("a new team is written in the language the app shows", async () => {
    const sent: unknown[] = [];
    const api = {
        post: async (_path: string, body: unknown) => {
            sent.push(body);
            return { teamDetails: { teamId: "t1" } };
        },
    } as never;
    const door = createTeamDoor(
        api,
        { userId: "u1", name: "Mika" },
        () => "x7k2qp",
        () => "ja"
    );
    await door.start("Mika");
    await door.create("Mika", false);
    expect(sent).toEqual([
        expect.objectContaining({ language: "ja" }),
        expect.objectContaining({ language: "ja" }),
    ]);
});
