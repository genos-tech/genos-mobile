import { checkAccount } from "@/features/session/check-account";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { ApiError } from "@shared/api";
import { myTeams } from "@shared/teams";

jest.mock("@/platform/servers", () => ({
    servers: { api: "https://api.example.test", live: null },
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});
jest.mock("@/platform/http", () => ({ send: jest.fn(async () => Promise.reject(new Error())) }));
jest.mock("@shared/teams", () => ({ myTeams: jest.fn() }));

const mockData = { teams: {} };
const mockCopies = new Set<string>();
jest.mock("@/features/data/data", () => ({
    openData: () => mockData,
    hasCopy: (_: unknown, id: string) => mockCopies.has(id),
}));
const mockChange = jest.fn(async (_teams: unknown, _id: string) => "changed");
jest.mock("@/features/teams/change-team", () => ({
    changeTeam: (teams: unknown, id: string) => mockChange(teams, id),
}));

const teamId = testGrant().account.teamId!;
const team = (id: string) => ({
    id,
    name: "A",
    guest: false,
    picture: "",
    ownerId: "",
    created: null,
});

// A page of the web app only gives the hint. What it means is the server's word.
test.each([
    { who: "left the team", answer: async () => [team("other")], status: "signed-out" },
    { who: "is in the team", answer: async () => [team(teamId)], status: "signed-in" },
    {
        who: "cannot be asked about",
        answer: () => Promise.reject(new ApiError("offline")),
        status: "signed-in",
    },
])("someone who $who is $status", async ({ answer, status }) => {
    await session.start(testGrant());
    jest.mocked(myTeams).mockImplementation(answer);
    await checkAccount();
    expect(session.state.status).toBe(status);
});

test("someone who left it and has another team on this phone goes there: what waits in it stays", async () => {
    await session.start(testGrant());
    mockCopies.add("other");
    jest.mocked(myTeams).mockResolvedValue([team("new"), team("other")]);
    await checkAccount();
    expect(mockChange).toHaveBeenCalledWith(mockData.teams, "other");
    expect(session.state.status).toBe("signed-in");
    // A phone that could not keep that is signed out, as with one team.
    mockChange.mockResolvedValueOnce("failed");
    await checkAccount();
    expect(session.state.status).toBe("signed-out");
});
