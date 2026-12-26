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
    whenStarted: async () => {},
    hasCopy: (_: unknown, id: string) => mockCopies.has(id),
}));
const mockChange = jest.fn(async (_teams: unknown, _id: string) => "changed");
jest.mock("@/features/teams/change-team", () => ({
    whenSettled: async () => {},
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
    { who: "is in no team any more", answer: async () => [], status: "signed-out" },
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

test("someone who left it goes to another team: first one on this phone, where something may wait", async () => {
    await session.start(testGrant());
    jest.mocked(myTeams).mockResolvedValue([team("new"), team("other")]);
    await checkAccount();
    expect(mockChange).toHaveBeenLastCalledWith(mockData.teams, "new");
    mockCopies.add("other");
    // Also when that does not work now: a sign-out would delete what waits there.
    for (const result of ["changed", "busy", "offline", "failed"]) {
        mockChange.mockResolvedValueOnce(result);
        await checkAccount();
        expect(mockChange).toHaveBeenLastCalledWith(mockData.teams, "other");
        expect(session.state.status).toBe("signed-in");
    }
});
