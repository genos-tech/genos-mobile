import { ApiError, createApi, type Transport } from "@shared/api";
import { createProfilePictures } from "@shared/profile-pictures";
import { createTeamAdmin, readEmails } from "@shared/team-admin";
import { createTeamProfiles } from "@shared/team-profile";
import { mayManage, mayRemove, roleIn, type TeamRole } from "@shared/team-roles";

test("addresses are read as people type and paste them", () => {
    expect(readEmails("")).toEqual({ emails: [], wrong: [] });
    expect(
        readEmails(
            "Ben@Example.com, clara@example.com;\nmika@example.co.jp　ines@example.com、ben@example.com "
        )
    ).toEqual({
        emails: ["ben@example.com", "clara@example.com", "mika@example.co.jp", "ines@example.com"],
        wrong: [],
    });
    // As a mail app copies them.
    expect(readEmails("Ben Okafor <ben@example.com>, Clara <clara@example.com>").emails).toEqual([
        "ben@example.com",
        "clara@example.com",
    ]);
    expect(readEmails("ben@example, @x.com ben@example.com").wrong).toEqual([
        "ben@example",
        "@x.com",
    ]);
});

test("an address before a name in brackets is not lost", () => {
    expect(readEmails("ben@example.com Tom <tom@example.com>").emails).toEqual([
        "ben@example.com",
        "tom@example.com",
    ]);
    expect(readEmails('"ben@example.com" <ben@example.com>, "O’Hara" <o@x.com>')).toEqual({
        emails: ["ben@example.com", "o@x.com"],
        wrong: [],
    });
    expect(readEmails("Ben <>")).toEqual({ emails: [], wrong: [] });
});

test("many are invited a few at a time, and what went out before a failure is said", async () => {
    const emails = Array.from({ length: 7 }, (_, at) => `p${at}@x.com`);
    const sentTo = (some: string[]) => ({
        status: 200,
        body: { results: some.map((email) => ({ email, status: "sent" })) },
    });
    const { it, sent } = await admin(sentTo(emails.slice(0, 5)), { status: 503 }, { status: 503 });
    const answer = await it.invite(emails);
    expect(sent.map(({ body }) => (body as { emails: string[] }).emails.length)).toEqual([5, 2]);
    expect(answer.map(({ status }) => status)).toEqual([
        ...Array(5).fill("sent"),
        "failed",
        "failed",
    ]);
    // When none went out, the addresses stay in the field.
    await expect(it.invite(emails)).rejects.toMatchObject({ kind: "server" });
});

test("who may do what is as in the web app", () => {
    const team = { ownerId: "o" };
    // The owner stands in the list as a viewer.
    expect(roleIn(team, { userId: "o", memberRole: "viewer" })).toBe("owner");
    expect(roleIn(team, { userId: "e", memberRole: "editor" })).toBe("editor");
    expect(roleIn(team, { userId: "v" })).toBe("viewer");
    const roles: TeamRole[] = ["owner", "editor", "viewer"];
    expect(roles.filter(mayManage)).toEqual(["owner", "editor"]);
    expect(mayManage(null)).toBe(false);
    expect(roles.filter((one) => mayRemove("owner", one))).toEqual(["editor", "viewer"]);
    expect(roles.filter((one) => mayRemove("editor", one))).toEqual(["viewer"]);
    expect(roles.filter((one) => mayRemove("viewer", one) || mayRemove(null, one))).toEqual([]);
});

const members = [
    { userId: "me", userName: "Mika", memberRole: "editor" },
    { userId: "ben", userName: "Ben", memberRole: "viewer" },
];
const mine = [{ teamId: "t1", teamName: "Kiosk Works", teamOwnerId: "o", teamImgPath: "a.png" }];

async function admin(...answers: { status: number; body?: unknown }[]) {
    const sent: { url: string; method: string; body: unknown; type?: string }[] = [];
    const queue = [
        { status: 200, body: { data: { members } } },
        { status: 200, body: mine as unknown },
        ...answers,
    ];
    const send: Transport = async (url, { method, body, headers }) => {
        const { pathname, search } = new URL(url);
        sent.push({
            url: pathname + search,
            method,
            type: headers["Content-Type"],
            body: typeof body === "string" ? JSON.parse(body) : body,
        });
        const answer = queue.shift()!;
        return { status: answer.status, json: async () => answer.body ?? {} };
    };
    const api = createApi({ base: "https://api.example.test", send, token: async () => "a" });
    const kept = new Map<string, string>();
    const store = {
        mark: async (key: string) => kept.get(key) ?? null,
        setMark: async (key: string, value: string) => void kept.set(key, value),
    };
    const clock = { now: 1_000_000 };
    const now = () => clock.now;
    const people = createProfilePictures({ store, api, teamId: "t1", now });
    const teams = createTeamProfiles({ store, api, teamId: "t1", now });
    await people.load();
    await teams.load();
    sent.length = 0;
    return {
        it: createTeamAdmin({ api, teamId: "t1", people, teams }),
        people,
        teams,
        sent,
        kept,
        clock,
    };
}

test("a new name is on every screen at once, and an old answer does not take it back", async () => {
    const { it, teams, sent, kept, clock } = await admin(
        { status: 200 },
        { status: 200, body: mine }
    );
    const seen = jest.fn();
    teams.subscribe(seen);
    clock.now += 90_000;
    await it.rename("Signs & Co");
    expect(sent).toEqual([
        expect.objectContaining({
            url: "/api/v2/team/profile/",
            method: "PUT",
            body: { team_id: "t1", team_name: "Signs & Co" },
        }),
    ]);
    expect(teams.team()?.name).toBe("Signs & Co");
    expect(teams.recent()?.name).toBe("Signs & Co");
    expect(seen).toHaveBeenCalledTimes(1);
    expect(kept.get("team-profile:t1")).toContain("Signs & Co");
    // The server remembers the list of teams for a minute, so it is not asked before.
    await teams.load();
    expect(sent).toHaveLength(1);
    clock.now += 60_000;
    expect(teams.recent()).toBeNull();
    await teams.load();
    expect(sent).toHaveLength(2);
});

test("a name that is taken changes nothing", async () => {
    const { it, teams } = await admin({ status: 409 });
    await expect(it.rename("Taken")).rejects.toMatchObject({ kind: "rejected", status: 409 });
    expect(teams.team()?.name).toBe("Kiosk Works");
});

test("a new picture goes with the team that it is for", async () => {
    const { it, teams, sent } = await admin({
        status: 200,
        body: { profile_image_file_name: "team_profiles/t1/b.png?v=2" },
    });
    await it.savePicture({ name: "profile.png", mime: "image/png", bytes: new Uint8Array([1]) });
    const text = new TextDecoder().decode(sent[0]!.body as Uint8Array);
    expect(text).toContain('name="team_id"\r\n\r\nt1\r\n');
    expect(text).toContain('name="team_profile_image"; filename="profile.png"');
    expect(teams.team()?.picture).toBe("team_profiles/t1/b.png?v=2");
});

test("it says what became of each address", async () => {
    const { it, sent } = await admin({
        status: 200,
        body: {
            results: [
                { email: "a@x.com", status: "sent" },
                { email: "b@x.com", status: "already_member" },
                { email: "c@x.com", status: "something new" },
                null,
            ],
        },
    });
    await expect(it.invite(["a@x.com", "b@x.com", "c@x.com"])).resolves.toEqual([
        { email: "a@x.com", status: "sent" },
        { email: "b@x.com", status: "already_member" },
        { email: "c@x.com", status: "failed" },
    ]);
    expect(sent[0]!.body).toEqual({ team_id: "t1", emails: ["a@x.com", "b@x.com", "c@x.com"] });
});

test("a role and a removal are in the list at once, and only when the server took them", async () => {
    const { it, people, sent, kept } = await admin(
        { status: 200 },
        { status: 403 },
        { status: 200, body: { openWork: { tasks: 2, milestones: 1 } } },
        { status: 200 }
    );
    await it.setRole("ben", "editor");
    expect(people.person("ben")?.memberRole).toBe("editor");
    await expect(it.setRole("ben", "viewer")).rejects.toBeInstanceOf(ApiError);
    expect(people.person("ben")?.memberRole).toBe("editor");
    await expect(it.openWork("ben")).resolves.toEqual({ tasks: 2, milestones: 1 });
    expect(sent[2]!.url).toBe("/api/v2/team/member/remove/?team_id=t1&user_id=ben");
    await it.remove("ben", true);
    expect(sent[3]!.body).toEqual({ team_id: "t1", user_id: "ben", unassign_open_tasks: true });
    expect(people.person("ben")).toBeNull();
    await new Promise((done) => setTimeout(done, 0));
    expect(kept.get("team:people")).not.toContain("ben");
});
