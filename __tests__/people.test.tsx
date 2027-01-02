import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { StyleSheet } from "react-native";

import { goToHuddle } from "@/features/huddle/open-huddle";
import { Face } from "@/features/people/face";
import { GroupScreen } from "@/features/people/group-screen";
import { PersonScreen } from "@/features/people/person-screen";
import { TeamScreen } from "@/features/people/team-screen";
import { type Api, ApiError } from "@shared/api";
import { createMentionGroups } from "@shared/mention-group";
import { createProfilePictures } from "@shared/profile-pictures";
import { createTeamProfiles } from "@shared/team-profile";

import { chooseFrom, menuChoices } from "./helpers/menu";
import { safetyOf } from "./helpers/safety";

const mockData: Record<string, unknown> = {};
const mockPush = jest.fn();
let mockFocused = true;
let mockOnline: ReadonlySet<string> = new Set();
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
let mockCalls = false;
jest.mock("@/features/huddle/huddle", () => ({
    useHuddlesOn: () => mockCalls,
    isLive: () => false,
}));
jest.mock("@/features/huddle/open-huddle", () => ({ goToHuddle: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", name: "Mika Lund", email: "mika@example.test" },
    }),
}));
let mockKnowsOffline = false;
let mockOffline = false;
jest.mock("@/features/chats/use-chats", () => ({
    useOnline: () => mockOnline,
    useKnowsOffline: () => mockKnowsOffline,
    useIsOffline: () => mockOffline,
}));
jest.mock("expo-router", () => ({
    router: { push: jest.fn() },
    useRouter: () => ({ push: mockPush }),
    useIsFocused: () => mockFocused,
    Stack: {
        // What the page puts at the top of the screen is drawn, as the bar draws it.
        Screen: ({ options }: { options?: { headerRight?: () => unknown } }) =>
            options?.headerRight?.() ?? null,
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Button: ({ children, onPress }: { children: string; onPress: () => void }) => {
                const { Text } = jest.requireActual("react-native");
                return <Text onPress={onPress}>{children}</Text>;
            },
        }),
    },
}));

const ben = {
    userId: "ben",
    userName: "Ben Okafor",
    userEmail: "ben@example.test",
    role: "Designer",
    aboutMe: "Screens and signs",
    customStatus: "Away",
    customStatusExpiry: null as string | null,
    currentLocation: "Africa/Nairobi",
    timezone: "Asia/Tokyo",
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
    // Each look is later than what still counts as new.
    let time = 0;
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
    const people = createProfilePictures({
        store,
        api,
        teamId: "t1",
        now: () => (time += 90_000),
    });
    const groups = createMentionGroups({ store, api });
    mockData.profilePictures = people;
    mockData.mentionGroups = groups;
    mockData.teamProfiles = createTeamProfiles({ store, api, teamId: "t1" });
    mockData.starter = { direct: jest.fn(async () => "c9") };
    mockData.chats = { get: () => ({ chats: [] }), started: jest.fn(async () => "listed") };
    return { get, people, groups, kept, answers };
}
const list = (...members: object[]) => ({ data: { members } });
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

beforeEach(() => {
    jest.clearAllMocks();
    mockOnline = new Set();
    mockFocused = true;
    mockKnowsOffline = false;
    mockOffline = false;
    mockCalls = false;
});

test("a person's page is there from the phone's copy, and then as they are now", async () => {
    let answer = (_list: object) => {};
    const { people, answers } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    answers.getTeamMembers = new Promise((resolve) => (answer = resolve));
    mockOnline = new Set(["ben"]);
    await render(<PersonScreen userId="ben" name="" />);
    expect(screen.getByText("Designer · Online")).toBeOnTheScreen();
    answer(list({ ...ben, role: "Lead designer" }, mika));
    await settle();
    expect(screen.getByText("Lead designer · Online")).toBeOnTheScreen();
    expect(screen.getByText("Screens and signs")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Local time, .*Nairobi$/)).toBeOnTheScreen();
    // Under the name, before anything else about them.
    expect(screen.getByLabelText("Status, Away")).toBeOnTheScreen();
    expect(screen.getByLabelText("Joined, Mar 4, 2025")).toBeOnTheScreen();
});

test("what they wrote about themselves is formatted, and a screen reader gets to its links", async () => {
    const about = "I draw **signs**. [Style guide](https://example.com/style)";
    const { people } = serve({ getTeamMembers: list({ ...ben, aboutMe: about }) });
    await people.refresh();
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(screen.queryByText(/\*\*|\]\(/)).toBeNull();
    const link = screen.getByText("Style guide");
    // Inside one accessible row the link would have no stop of its own.
    let around = link.parent;
    while (around) {
        if (around.type === "View") expect(around.props.accessible).not.toBe(true);
        around = around.parent;
    }
});

test("writing to them opens the chat with them, and says when it cannot", async () => {
    const { people } = serve({ getTeamMembers: list(ben) });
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
    const { people } = serve({ getTeamMembers: list(mine) });
    await people.refresh();
    await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.getByText("Mika Lund (you)")).toBeOnTheScreen();
    expect(screen.queryByText("Message")).toBeNull();
    expect(screen.queryByText(/Lunch/)).toBeNull();
    // Both lead to where it is changed.
    await fireEvent.press(screen.getByText("Set your status…"));
    expect(mockPush).toHaveBeenLastCalledWith("/status");
    await fireEvent.press(screen.getByText("Edit"));
    expect(mockPush).toHaveBeenLastCalledWith("/edit-profile");
});

test("a status says until when, and only one's own can be changed", async () => {
    const customStatusExpiry = new Date(Date.now() + 3_600_000).toISOString();
    const { people } = serve({ getTeamMembers: list({ ...ben, customStatusExpiry }) });
    await people.refresh();
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(screen.getByLabelText(/^Status, Away\s+until /)).toBeOnTheScreen();
    expect(screen.queryByText("Edit")).toBeNull();
});

test("someone not heard from is called offline only once the phone has listened a while", async () => {
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const page = await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(screen.getByText("Designer")).toBeOnTheScreen();
    mockKnowsOffline = true;
    await page.rerender(<PersonScreen userId="ben" name="" />);
    expect(screen.getByText("Designer · Offline")).toBeOnTheScreen();
});

/** How round the top of the card is that the text stands in. */
function cardTop(text: string): number {
    let node = screen.getByText(text).parent;
    while (node && StyleSheet.flatten(node.props.style)?.borderTopStartRadius === undefined) {
        node = node.parent;
    }
    return StyleSheet.flatten(node!.props.style).borderTopStartRadius as number;
}

test("one's own page says how the others see one, and nothing of it without a connection", async () => {
    const { people } = serve({
        getTeamMembers: list(ben, { ...mika, customStatus: "Lunch" }),
    });
    await people.refresh();
    mockData.myProfile = { save: jest.fn() };
    mockOnline = new Set(["me"]);
    const page = await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.getByLabelText("Online status")).toHaveProp("value", "Online");
    await act(() => people.change("me", { offlineForced: true }));
    expect(screen.getByLabelText("Online status")).toHaveProp("value", "Offline");
    // Under the online row, the status row is not the top of the card.
    expect(cardTop("Lunch")).toBe(0);
    mockOffline = true;
    await page.rerender(<PersonScreen userId="me" name="" />);
    expect(screen.queryByLabelText("Online status")).toBeNull();
    // Without that row it is, and its corners are round.
    expect(cardTop("Lunch")).toBeGreaterThan(0);
});

test("a person of another team says which, and is read with the whole list", async () => {
    const { people, get } = serve({ getTeamMembers: list(clara) });
    await people.refresh();
    await render(<PersonScreen userId="clara" name="" />);
    await settle();
    expect(screen.getByText("From Print")).toBeOnTheScreen();
    expect(get.mock.calls.every(([path]) => path.includes("getTeamMembers"))).toBe(true);
});

test("the chat does not open over what somebody went on to", async () => {
    let direct = (_id: string) => {};
    const { people } = serve({ getTeamMembers: list(ben) });
    await people.refresh();
    mockData.starter = { direct: () => new Promise((resolve) => (direct = resolve)) };
    const page = await render(<PersonScreen userId="ben" name="" />);
    await settle();
    await fireEvent.press(screen.getByText("Message"));
    mockFocused = false;
    await page.rerender(<PersonScreen userId="ben" name="" />);
    direct("c9");
    await settle();
    expect(mockPush).not.toHaveBeenCalled();
});

test("someone who left since the list was kept is not shown as one of the team", async () => {
    const { people, answers } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    answers.getTeamMembers = list(mika);
    await render(<PersonScreen userId="ben" name="Ben Okafor" />);
    await settle();
    expect(screen.getByText("Not in your team")).toBeOnTheScreen();
    expect(screen.queryByText("Message")).toBeNull();
});

test("a guest, who is not in the team's list, still has their own page", async () => {
    serve({ getTeamMembers: list(ben) });
    await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.getByText("Mika Lund (you)")).toBeOnTheScreen();
    expect(screen.getByText("mika@example.test")).toBeOnTheScreen();
    expect(screen.queryByText("Not in your team")).toBeNull();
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

test("a mention group is shown also when the team's list does not come", async () => {
    const { people, answers } = serve({
        getTeamMembers: list(ben),
        members: { memberUserIds: ["ben", "left"] },
    });
    await people.refresh();
    answers.getTeamMembers = new ApiError("offline");
    await render(<GroupScreen id="7" name="design" />);
    await settle();
    expect(screen.getByText("Ben Okafor")).toBeOnTheScreen();
    expect(screen.queryByText("Couldn’t load the group")).toBeNull();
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
    expect(screen.getByLabelText("Mika Lund (you), Member")).toBeOnTheScreen();
    // She works with the team and is in another one.
    expect(screen.queryByText("Clara")).toBeNull();
    expect(screen.getByLabelText("Created, Sep 2, 2024")).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText("Mika Lund (you), Member"));
    expect(router.push).toHaveBeenCalledWith("/person/me?name=Mika%20Lund");
    // The next time without a network it is there from the phone's copy.
    await screen.unmount();
    answers.getMyTeams = answers.getTeamMembers = new ApiError("offline");
    get.mockClear();
    await render(<TeamScreen />);
    await settle();
    expect(screen.getByText("Kiosk Works")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika Lund (you), Member")).toBeOnTheScreen();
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

test("the one page of a person also reports and blocks them", async () => {
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const { safety } = await safetyOf();
    mockData.safety = safety;
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(screen.getByRole("button", { name: "Report person" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Block" })).toBeOnTheScreen();
    // Not one's own.
    await screen.unmount();
    await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.queryByRole("button", { name: "Block" })).toBeNull();
    safety.stop();
    delete mockData.safety;
});

test("on the page of a blocked person: a quiet Unblock, and a row to see the chat", async () => {
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const { safety, asked } = await safetyOf({ blocked: [["ben", "Ben Okafor"]] });
    mockData.safety = safety;
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    const names = () =>
        screen.getAllByRole("button").map((one) => one.props.accessibilityLabel as string);
    // Unblock first, then writing.
    expect(names().indexOf("Unblock")).toBeLessThan(names().indexOf("See the chat"));
    expect(screen.queryByRole("button", { name: "Block" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "See the chat" }));
    await settle();
    expect(mockPush).toHaveBeenCalledWith("/chat/c9");
    await fireEvent.press(screen.getByRole("button", { name: "Unblock" }));
    await settle();
    expect(asked.some((path) => path.includes("/ben/"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Unblock" })).toBeNull();
    expect(screen.getByRole("button", { name: "Block" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Message" })).toBeOnTheScreen();
});

test("Call opens the window of the direct chat with them, which is made when there is none", async () => {
    mockCalls = true;
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const page = await render(<PersonScreen userId="ben" name="" />);
    await settle();
    const { direct } = mockData.starter as { direct: jest.Mock };
    await fireEvent.press(screen.getByRole("button", { name: "Call" }));
    await settle();
    expect(direct).toHaveBeenCalledWith("ben");
    expect((mockData.chats as { started: jest.Mock }).started).toHaveBeenCalledWith("c9");
    expect(goToHuddle).toHaveBeenLastCalledWith("c9", { join: false });
    // A chat that is here already is not asked for again.
    direct.mockClear();
    mockData.chats = {
        get: () => ({ chats: [{ id: "c1", kind: 1, dmPartner: { userId: "ben" } }] }),
    };
    await page.rerender(<PersonScreen userId="ben" name="" />);
    await fireEvent.press(screen.getByRole("button", { name: "Call" }));
    await settle();
    expect(direct).not.toHaveBeenCalled();
    expect(goToHuddle).toHaveBeenLastCalledWith("c1", { join: false });
});

test("a call that cannot be opened is said under the buttons", async () => {
    mockCalls = true;
    const { people } = serve({ getTeamMembers: list(ben) });
    await people.refresh();
    mockData.starter = { direct: jest.fn().mockRejectedValue(new ApiError("offline")) };
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Call" }));
    await settle();
    expect(screen.getByText("The call could not be opened. Try again.")).toBeOnTheScreen();
    expect(goToHuddle).not.toHaveBeenCalled();
});

test("there is no Call where nobody can be called: no calls, blocked, or oneself", async () => {
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const none = () => expect(screen.queryByRole("button", { name: "Call" })).toBeNull();
    const page = await render(<PersonScreen userId="ben" name="" />);
    await settle();
    none();
    await page.unmount();
    mockCalls = true;
    const own = await render(<PersonScreen userId="me" name="" />);
    await settle();
    none();
    await own.unmount();
    const { safety } = await safetyOf({ blocked: [["ben", "Ben Okafor"]] });
    mockData.safety = safety;
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    none();
    // Only the report is left at the top: unblocking is the big button.
    expect(menuChoices("More")).toEqual(["Report person"]);
    safety.stop();
    delete mockData.safety;
});

test("report and block are at the top of a person's page too, not of one's own", async () => {
    const { people } = serve({ getTeamMembers: list(ben, mika) });
    await people.refresh();
    const { safety } = await safetyOf();
    mockData.safety = safety;
    const page = await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(menuChoices("More")).toEqual(["Report person", "Block"]);
    await chooseFrom("More", "Block");
    expect(router.push).toHaveBeenLastCalledWith("/block");
    await page.unmount();
    await render(<PersonScreen userId="me" name="" />);
    await settle();
    expect(screen.queryByLabelText("More", { includeHiddenElements: true })).toBeNull();
    safety.stop();
    delete mockData.safety;
});
