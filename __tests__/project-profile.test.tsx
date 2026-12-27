import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { Dimensions } from "react-native";

import { ProjectProfileScreen } from "@/features/projects/profile-screen";
import { ProjectTitle } from "@/features/projects/project-title";
import { type Api, ApiError } from "@shared/api";
import { createProjectProfiles, type ProjectProfileStore } from "@shared/project-profile";

const mockData: { projectProfiles?: unknown } = {};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Me" } }),
}));
jest.mock("expo-router", () => ({
    router: { push: jest.fn() },
    useNavigation: () => ({ isFocused: () => true }),
    Stack: { Screen: () => null, Toolbar: () => null },
}));

const answer = {
    projectId: 7,
    projectName: "Kiosk launch",
    teamId: "t1",
    code: "KSK",
    ownerUserId: "o",
    isPrivate: true,
    workingDays: [5, 1, 9, 3],
    tsCreatedAt: "2026-03-04T10:00:00Z",
    projectMembers: [
        { userId: "a", userName: "Ana", memberRole: "editor", teamId: "t1", teamName: "Us" },
        {
            userId: "o",
            userName: "Mika",
            userEmail: "mika@example.test",
            currentLocation: "Oslo",
            memberRole: "viewer",
            teamId: "t1",
        },
        { userId: "c", userName: "Clara", memberRole: "viewer", teamId: "t2", teamName: "Print" },
        { userName: "nobody" },
    ],
    projectLabels: [{ labelId: 1, name: "Hardware", color: "red" }, { name: "no id" }],
};

function keeping() {
    const kept = new Map<string, string>();
    const store: ProjectProfileStore = {
        mark: async (key) => kept.get(key) ?? null,
        setMark: async (key, value) => void kept.set(key, value),
    };
    return { kept, store };
}

function server(...answers: unknown[]) {
    const get = jest.fn(async () => {
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return next;
    });
    return { api: { get } as unknown as Api, get };
}

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

test("only what the page shows is kept of the members, the owner first", async () => {
    const { kept, store } = keeping();
    const { api, get } = server(answer);
    const profiles = createProjectProfiles({ store, api, teamId: "t1" });
    const read = await profiles.load(7);

    expect(get).toHaveBeenCalledWith("/api/v2/project/profile/", {
        team_id: "t1",
        project_id: "7",
    });
    expect(read).toMatchObject({
        name: "Kiosk launch",
        code: "KSK",
        teamId: "t1",
        external: false,
        isPrivate: true,
        workingDays: [1, 3, 5],
        labels: [{ id: 1, name: "Hardware" }],
        members: [
            { userId: "o", role: "owner", team: "" },
            { userId: "a", role: "editor", team: "" },
            { userId: "c", role: "viewer", team: "Print" },
        ],
    });
    expect(kept.get("project-profile:7")).not.toMatch(/example|Oslo/);
    expect(await profiles.kept(7)).toEqual(read);
});

test("what an older app kept is completed", async () => {
    const { kept, store } = keeping();
    const { api } = server();
    kept.set("project-profile:7", JSON.stringify({ name: "Kiosk launch", members: [] }));
    const profiles = createProjectProfiles({ store, api, teamId: "t1" });
    expect(await profiles.kept(7)).toMatchObject({
        name: "Kiosk launch",
        teamId: "t1",
        external: false,
        archived: null,
    });
    expect(await profiles.kept(8)).toBeNull();
});

test("a project this person may no longer see is not kept", async () => {
    const { store } = keeping();
    const { api } = server(answer, new ApiError("not-found", 404, true));
    const profiles = createProjectProfiles({ store, api, teamId: "t1" });
    await profiles.load(7);
    expect(await profiles.load(7)).toBe("gone");
    expect(await profiles.kept(7)).toBeNull();
});

test("a refusal that is not the server's own says nothing about the project", async () => {
    const { store } = keeping();
    const { api } = server(answer, new ApiError("forbidden", 403, false));
    const profiles = createProjectProfiles({ store, api, teamId: "t1" });
    await profiles.load(7);
    await expect(profiles.load(7)).rejects.toThrow();
    expect(await profiles.kept(7)).not.toBeNull();
});

function use(...answers: unknown[]) {
    const { store } = keeping();
    const { api } = server(...answers);
    const profiles = createProjectProfiles({ store, api, teamId: "t1" });
    mockData.projectProfiles = profiles;
    return profiles;
}

test("the page says what the project is and who is in it", async () => {
    use(answer);
    await render(<ProjectProfileScreen id={7} />);
    await settle();

    expect(screen.getByText("Kiosk launch")).toBeOnTheScreen();
    expect(screen.getByText("Private")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika, Owner")).toBeOnTheScreen();
    expect(screen.getByLabelText("Clara, Viewer, From Print")).toBeOnTheScreen();
    expect(screen.getByLabelText("Code, KSK")).toBeOnTheScreen();
    expect(screen.getByLabelText("Working days, Mon, Wed, Fri")).toBeOnTheScreen();
    expect(screen.getByLabelText("Tags, Hardware")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Created, Mar \d, 2026$/)).toBeOnTheScreen();
});

test("without a network what was last read is shown, and says so", async () => {
    const profiles = use(answer, new ApiError("offline"));
    await profiles.load(7);
    await render(<ProjectProfileScreen id={7} />);
    await settle();
    expect(screen.getByText("Kiosk launch")).toBeOnTheScreen();
    expect(screen.getByText("Offline. This is what was last read.")).toBeOnTheScreen();
});

test("a first read that fails can be tried again", async () => {
    use(new ApiError("offline"), answer);
    await render(<ProjectProfileScreen id={7} />);
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByText("Kiosk launch")).toBeOnTheScreen();
});

test("a project that is gone says so", async () => {
    use(new ApiError("not-found", 404, true));
    await render(<ProjectProfileScreen id={7} />);
    await settle();
    expect(screen.getByText("This project isn’t available")).toBeOnTheScreen();
});

test("the project's name in a bar opens its page", async () => {
    await render(<ProjectTitle id={7} name="Kiosk launch" />);
    await fireEvent.press(screen.getByRole("button", { name: "Kiosk launch" }));
    expect(router.push).toHaveBeenCalledWith("/project/7/profile");
    // A longer one ends before the bar's buttons, which are wider with large text, as here.
    const { width, fontScale } = Dimensions.get("window");
    const large = fontScale >= 1.5;
    expect(screen.getByRole("button")).toHaveStyle({ maxWidth: width - (large ? 212 : 196) });
    // With a third button after it, it has less.
    await screen.rerender(<ProjectTitle id={7} name="Kiosk launch" third />);
    expect(screen.getByRole("button")).toHaveStyle({ maxWidth: width - (large ? 264 : 248) });
});
