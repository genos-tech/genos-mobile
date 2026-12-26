import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import { Face } from "@/features/people/face";
import { GroupScreen } from "@/features/people/group-screen";
import { PersonScreen } from "@/features/people/person-screen";
import { TeamScreen } from "@/features/people/team-screen";
import { type Api, ApiError } from "@shared/api";
import { createMentionGroups } from "@shared/mention-group";
import { createProfilePictures } from "@shared/profile-pictures";
import { createTeamProfiles } from "@shared/team-profile";

const mockData: Record<string, unknown> = {};
const mockPush = jest.fn();
let mockOnline: ReadonlySet<string> = new Set();
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
jest.mock("@/features/chats/use-chats", () => ({ useOnline: () => mockOnline }));
jest.mock("expo-router", () => ({
    router: { push: jest.fn() },
    useRouter: () => ({ push: mockPush }),
    Stack: { Screen: () => null },
}));

const ben = {
    userId: "ben",
    userName: "Ben Okafor",
    userEmail: "ben@example.test",
    role: "Designer",
    aboutMe: "Screens and signs",
    customStatus: "Away",
    customStatusExpiry: null as string | null,
    currentLocation: "Nairobi",
    timezone: "Africa/Nairobi",
    tsJoined: "2025-03-04T10:00:00Z",
};
const clara = {
    userId: "clara",
    userName: "Clara",
    isExternal: true,
    teamName: "Us",
    homeTeamName: "Print",
};
const mika = { userId: "me", userName: "Mika Lund" };

/** A server that answers by the end of the path. */
function serve(answers: Record<string, unknown>) {
    const kept = new Map<string, string>();
    const store = {
        mark: async (key: string) => kept.get(key) ?? null,
        setMark: async (key: string, value: string) => void kept.set(key, value),
    };
    const get = jest.fn(async (path: string, _query?: object) => {
        const answer = answers[path.split("/").at(-2)!];
        if (answer instanceof Error) throw answer;
        return answer;
    });
    const api = { get } as unknown as Api;
    const people = createProfilePictures({ store, api, teamId: "t1" });
    const groups = createMentionGroups({ store, api });
    mockData.profilePictures = people;
    mockData.mentionGroups = groups;
    mockData.teamProfiles = createTeamProfiles({ store, api, teamId: "t1" });
    mockData.starter = { direct: jest.fn(async () => "c9") };
    return { get, people, groups, kept, answers };
}
const list = (...members: object[]) => ({ data: { members } });
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

beforeEach(() => {
    jest.clearAllMocks();
    mockOnline = new Set();
});

test("a person's page is there from the phone's copy, and then as they are now", async () => {
    let answer = (_row: object) => {};
    const { people, get } = serve({
        getTeamMembers: list(ben, mika),
        getTeamMemberInfo: new Promise((resolve) => (answer = resolve)),
    });
    await people.refresh();
    mockOnline = new Set(["ben"]);
    await render(<PersonScreen userId="ben" name="" />);
    expect(screen.getByText("Designer · Online")).toBeOnTheScreen();
    answer({ ...ben, role: "Lead designer", tsJoined: "" });
    await settle();
    expect(screen.getByText("Lead designer · Online")).toBeOnTheScreen();
    expect(screen.getByText("Screens and signs")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Local time, .*Nairobi$/)).toBeOnTheScreen();
    expect(screen.getByLabelText("Status, Away")).toBeOnTheScreen();
    // The answer for one person does not say when they joined.
    expect(screen.getByLabelText("Joined, Mar 4, 2025")).toBeOnTheScreen();
    expect(get).toHaveBeenLastCalledWith("/api/v2/team/getTeamMemberInfo/", {
        team_id: "t1",
        user_id: "ben",
    });
});

test("writing to them opens the chat with them, and says when it cannot", async () => {
    const { people } = serve({ getTeamMembers: list(ben), getTeamMemberInfo: ben });
    await people.refresh();
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    await fireEvent.press(screen.getByText("Message"));
    expect(mockPush).toHaveBeenCalledWith("/chat/c9");
    jest.mocked((mockData.starter as { direct: jest.Mock }).direct).mockRejectedValue(
        new ApiError("offline")
    );
    await fireEvent.press(screen.getByText("Message"));
    expect(screen.getByText("The chat could not be opened. Try again.")).toBeOnTheScreen();
});

test("one's own page has no way to write, and a status that ended is gone", async () => {
    const mine = {
        ...mika,
        customStatus: "Lunch",
        customStatusExpiry: "2020-01-01T00:00:00Z",
    };
    const { people } = serve({ getTeamMembers: list(mine), getTeamMemberInfo: mine });
    await people.refresh();
    await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.getByText("Mika Lund (you)")).toBeOnTheScreen();
    expect(screen.queryByText("Message")).toBeNull();
    expect(screen.queryByLabelText(/^Status/)).toBeNull();
});

test("a person of another team says which, and is read with the whole list", async () => {
    const { people, get } = serve({ getTeamMembers: list(clara) });
    await people.refresh();
    await render(<PersonScreen userId="clara" name="" />);
    await settle();
    expect(screen.getByText("From Print")).toBeOnTheScreen();
    expect(get.mock.calls.every(([path]) => path.includes("getTeamMembers"))).toBe(true);
});

test("someone who is not in the team is named, with why there is nothing", async () => {
    serve({ getTeamMembers: list(ben) });
    await render(<PersonScreen userId="gone" name="Old Friend" />);
    await settle();
    expect(screen.getByText("Old Friend")).toBeOnTheScreen();
    expect(screen.getByText("Not in your team")).toBeOnTheScreen();
    expect(screen.queryByText("Message")).toBeNull();
});

test("without a network the page can be asked for again", async () => {
    const { answers } = serve({ getTeamMembers: new ApiError("offline") });
    await render(<PersonScreen userId="ben" name="Ben" />);
    await settle();
    expect(screen.getByText("Couldn’t load the profile")).toBeOnTheScreen();
    answers.getTeamMembers = list(ben);
    await fireEvent.press(screen.getByText("Try again"));
    await settle();
    expect(screen.getByText("Designer")).toBeOnTheScreen();
});

test("a mention group shows its people, and each opens their page", async () => {
    const { kept } = serve({
        getTeamMembers: list(ben, mika, clara),
        members: { memberUserIds: ["me", "ben", "left"] },
    });
    await render(<GroupScreen id="7" name="design" />);
    await settle();
    expect(screen.getByText("@design")).toBeOnTheScreen();
    expect(screen.queryByText("Clara")).toBeNull();
    expect(kept.get("mention-group:7")).toBe('["me","ben","left"]');
    await fireEvent.press(screen.getByLabelText("Ben Okafor, Designer"));
    expect(router.push).toHaveBeenCalledWith("/person/ben?name=Ben%20Okafor");
});

test("a mention group that is gone says so, and nothing of it is kept", async () => {
    const { kept } = serve({ members: new ApiError("not-found", 404, true) });
    kept.set("mention-group:7", '["ben"]');
    await render(<GroupScreen id="7" name="design" />);
    await settle();
    expect(screen.getByText("This group isn’t available")).toBeOnTheScreen();
    expect(kept.get("mention-group:7")).toBe("null");
});

test("the team's page shows its own people, who owns it, and leads to each", async () => {
    const team = {
        teamId: "t1",
        teamName: "Kiosk Works",
        teamImgPath: "",
        teamOwnerId: "ben",
        tsCreatedAt: "2024-09-02T10:00:00Z",
    };
    const { answers, get } = serve({
        getMyTeams: [team, { ...team, teamId: "t2", teamName: "Other" }],
        getTeamMembers: list(ben, mika, clara),
    });
    await render(<TeamScreen />);
    await settle();
    expect(screen.getByText("Kiosk Works")).toBeOnTheScreen();
    expect(screen.getByLabelText("Ben Okafor, Owner, Designer")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika Lund (you)")).toBeOnTheScreen();
    // She works with the team and is in another one.
    expect(screen.queryByText("Clara")).toBeNull();
    expect(screen.getByLabelText("Created, Sep 2, 2024")).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText("Mika Lund (you)"));
    expect(router.push).toHaveBeenCalledWith("/person/me?name=Mika%20Lund");
    // The next time without a network it is there from the phone's copy.
    await screen.unmount();
    answers.getMyTeams = answers.getTeamMembers = new ApiError("offline");
    get.mockClear();
    await render(<TeamScreen />);
    await settle();
    expect(screen.getByText("Kiosk Works")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika Lund (you)")).toBeOnTheScreen();
});

test("a face opens its person, and one of nobody known does nothing", async () => {
    await render(
        <>
            <Face alone name="Ben" size={32} userId="ben" />
            <Face alone name="Someone" size={32} />
        </>
    );
    const [face, ...more] = screen.getAllByRole("button");
    expect(more).toEqual([]);
    expect(face).toHaveProp("hitSlop", 6);
    await fireEvent.press(face!);
    expect(router.push).toHaveBeenCalledWith("/person/ben?name=Ben");
});
