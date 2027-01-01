import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { EditTeamScreen } from "@/features/people/edit-team-screen";
import { InviteScreen } from "@/features/people/invite-screen";
import { PersonScreen } from "@/features/people/person-screen";
import { TeamScreen } from "@/features/people/team-screen";
import { ApiError } from "@shared/api";
import { createProfilePictures } from "@shared/profile-pictures";
import { createTeamProfiles } from "@shared/team-profile";

import { chooseFrom, menuChoices } from "./helpers/menu";

const mockData: Record<string, unknown> = {};
const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", name: "Mika Lund", email: "mika@example.test" },
    }),
}));
jest.mock("@/features/chats/use-chats", () => ({
    useOnline: () => new Set(),
    useKnowsOffline: () => false,
    useIsOffline: () => false,
}));
jest.mock("@/platform/pick", () => ({ discard: jest.fn(), bytesOf: jest.fn() }));
jest.mock("expo-router", () => {
    const { Text } = jest.requireActual("react-native");
    const Button = (props: {
        children?: string;
        accessibilityLabel?: string;
        disabled?: boolean;
        onPress: () => void;
    }) => (
        <Text
            accessibilityRole="button"
            accessibilityLabel={props.accessibilityLabel ?? props.children}
            accessibilityState={{ disabled: !!props.disabled }}
            onPress={props.disabled ? undefined : props.onPress}
        >
            {props.children}
        </Text>
    );
    return {
        router: { push: jest.fn() },
        useRouter: () => mockRouter,
        useIsFocused: () => true,
        Stack: {
            Screen: () => null,
            Toolbar: Object.assign(({ children }: { children: unknown }) => children, { Button }),
        },
    };
});

const admin = {
    rename: jest.fn(async (_name: string) => {}),
    savePicture: jest.fn(async () => {}),
    invite: jest.fn(),
    setRole: jest.fn(async (_id: string, _role: string) => {}),
    openWork: jest.fn(async () => ({ tasks: 0, milestones: 0 })),
    remove: jest.fn(async (_id: string, _unassign: boolean) => {}),
};
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const button = (name: string) => screen.getByRole("button", { name });

/** The team as somebody sees it who is that in it. */
async function as(role: "owner" | "editor" | "viewer" | "guest") {
    const row = (userId: string, userName: string, memberRole: string) => ({
        userId,
        userName,
        memberRole,
    });
    const members = [
        row("ben", "Ben Okafor", "viewer"),
        row("clara", "Clara Lind", "editor"),
        row("me", "Mika Lund", role === "editor" ? "editor" : "viewer"),
        row("oli", "Oli Berg", "viewer"),
        { ...row("ext", "Ines", "viewer"), isExternal: true, homeTeamName: "Print" },
    ];
    const api = {
        get: async (path: string) =>
            path.includes("getMyTeams")
                ? [
                      {
                          teamId: "t1",
                          teamName: "Kiosk Works",
                          teamOwnerId: role === "owner" ? "me" : "oli",
                          isGuest: role === "guest",
                      },
                  ]
                : { data: { members } },
    } as never;
    const store = { mark: async () => null, setMark: async () => {} };
    const people = createProfilePictures({ store, api, teamId: "t1" });
    const teams = createTeamProfiles({ store, api, teamId: "t1" });
    await people.load();
    Object.assign(mockData, { profilePictures: people, teamProfiles: teams, teamAdmin: admin });
    return { people, teams };
}

let alert: jest.SpyInstance;
beforeEach(() => {
    jest.clearAllMocks();
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

test.each(["owner", "editor"] as const)("an %s edits the team and invites", async (role) => {
    await as(role);
    await render(<TeamScreen />);
    await settle();
    await fireEvent.press(button("Edit"));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/edit-team");
    await fireEvent.press(screen.getByLabelText("Invite members"));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/invite");
    expect(screen.getByLabelText("Clara Lind, Editor")).toBeOnTheScreen();
    expect(screen.getByLabelText("Ben Okafor, Viewer")).toBeOnTheScreen();
});

test.each(["viewer", "guest"] as const)("a %s only sees it", async (role) => {
    await as(role);
    const { unmount } = await render(<TeamScreen />);
    await settle();
    expect(screen.getByText("Kiosk Works")).toBeOnTheScreen();
    expect(screen.queryByText("Edit")).toBeNull();
    expect(screen.queryByText("Invite members")).toBeNull();
    await unmount();
    await render(<PersonScreen userId="ben" name="" />);
    await settle();
    expect(screen.queryByText("Role")).toBeNull();
    expect(screen.queryByText("Remove from the team")).toBeNull();
});

test("a name that is taken is said, and stays to be changed", async () => {
    await as("owner");
    await render(<EditTeamScreen />);
    await settle();
    expect(button("Save")).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Team name"), " Signs & Co ");
    admin.rename.mockRejectedValueOnce(new ApiError("rejected", 409));
    await fireEvent.press(button("Save"));
    await settle();
    expect(screen.getByText("Another team already uses that name.")).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(button("Save"));
    await settle();
    expect(admin.rename).toHaveBeenLastCalledWith("Signs & Co");
    expect(admin.savePicture).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

describe("invitations", () => {
    test("a wrong address is named, and nothing is sent", async () => {
        await as("owner");
        await render(<InviteScreen />);
        expect(button("Send")).toBeDisabled();
        await fireEvent.changeText(
            screen.getByLabelText("Email addresses"),
            "ben@example.com clara@example"
        );
        await fireEvent.press(button("Send"));
        expect(screen.getByText("Not an email address: clara@example")).toBeOnTheScreen();
        await fireEvent.changeText(screen.getByLabelText("Email addresses"), " , ");
        await fireEvent.press(button("Send"));
        expect(screen.getByText("Enter at least one email address.")).toBeOnTheScreen();
        expect(admin.invite).not.toHaveBeenCalled();
    });

    test("without a connection the addresses stay, and then each has its answer", async () => {
        await as("owner");
        await render(<InviteScreen />);
        const typed = "ben@example.com, clara@example.com";
        await fireEvent.changeText(screen.getByLabelText("Email addresses"), typed);
        admin.invite.mockRejectedValueOnce(new ApiError("offline"));
        await fireEvent.press(button("Send"));
        await settle();
        expect(screen.getByText("No connection. The addresses are still here.")).toBeOnTheScreen();
        expect(screen.getByLabelText("Email addresses")).toHaveProp("value", typed);
        admin.invite.mockResolvedValueOnce([
            { email: "ben@example.com", status: "sent" },
            { email: "clara@example.com", status: "already_member" },
        ]);
        await fireEvent.press(button("Send"));
        await settle();
        expect(screen.getByLabelText("ben@example.com, Invite sent")).toBeOnTheScreen();
        expect(screen.getByLabelText("clara@example.com, Already a member")).toBeOnTheScreen();
        await fireEvent.press(button("Done"));
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
});

describe("somebody in the team", () => {
    const open = async (userId: string) => {
        await render(<PersonScreen userId={userId} name="" />);
        await settle();
    };

    test("their role is chosen in a menu, and why it did not change is said there", async () => {
        await as("editor");
        await open("ben");
        expect(menuChoices("Role")).toEqual(["Editor", "Viewer"]);
        await chooseFrom("Role", "Viewer");
        expect(admin.setRole).not.toHaveBeenCalled();
        admin.setRole.mockRejectedValueOnce(new ApiError("server"));
        await chooseFrom("Role", "Editor");
        await settle();
        expect(admin.setRole).toHaveBeenCalledWith("ben", "editor");
        expect(screen.getByText("Couldn’t change that member’s role.")).toBeOnTheScreen();
        admin.setRole.mockRejectedValueOnce(new ApiError("forbidden", 403));
        await chooseFrom("Role", "Editor");
        await settle();
        expect(screen.getByText("You can’t do this in the team any more.")).toBeOnTheScreen();
    });

    test("an editor removes no editor, and nobody the owner or one of another team", async () => {
        await as("editor");
        await open("clara");
        expect(screen.getByLabelText("Role", { includeHiddenElements: true })).toBeOnTheScreen();
        expect(screen.queryByText("Remove from the team")).toBeNull();
        await open("oli");
        expect(screen.queryByLabelText("Role", { includeHiddenElements: true })).toBeNull();
        await open("ext");
        expect(screen.queryByLabelText("Role", { includeHiddenElements: true })).toBeNull();
        await open("me");
        expect(screen.queryByLabelText("Role", { includeHiddenElements: true })).toBeNull();
    });

    test("a removal asks first, names their open work, and then the page closes", async () => {
        const { people } = await as("owner");
        await open("ben");
        admin.openWork.mockResolvedValueOnce({ tasks: 2, milestones: 1 });
        await fireEvent.press(screen.getByText("Remove from the team"));
        await settle();
        expect(admin.remove).not.toHaveBeenCalled();
        const [title, body, buttons] = alert.mock.calls[0];
        expect(title).toBe("Remove Ben Okafor from Kiosk Works?");
        expect(body).toContain("They have 2 open tasks and 1 milestone.");
        expect(buttons.map((one: { text: string }) => one.text)).toEqual([
            "Remove and unassign their open work",
            "Remove, keep their work assigned",
            "Cancel",
        ]);
        admin.remove.mockImplementationOnce(async (id) => people.remove(id));
        await act(async () => buttons[0].onPress());
        await settle();
        expect(admin.remove).toHaveBeenCalledWith("ben", true);
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
        // Until it is gone it is their page, not one that says they left.
        expect(screen.getByText("Ben Okafor")).toBeOnTheScreen();
    });

    test("without open work there is one way to remove them, and without a connection none", async () => {
        await as("owner");
        await open("ben");
        admin.openWork.mockRejectedValueOnce(new ApiError("offline"));
        await fireEvent.press(screen.getByText("Remove from the team"));
        await settle();
        expect(alert).not.toHaveBeenCalled();
        expect(screen.getByText("No connection. Try again when you’re online.")).toBeOnTheScreen();
        await fireEvent.press(screen.getByText("Remove from the team"));
        await settle();
        const buttons = alert.mock.calls[0][2];
        expect(buttons.map((one: { text: string }) => one.text)).toEqual(["Remove", "Cancel"]);
        await act(async () => buttons[0].onPress());
        await settle();
        expect(admin.remove).toHaveBeenCalledWith("ben", false);
    });
});
