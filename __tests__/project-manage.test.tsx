/** Changing a project from its page, over a server that keeps what it is told. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { currentPick } from "@/features/pick/pick";
import { AddToProjectScreen } from "@/features/projects/add-people-screen";
import { EditProjectScreen } from "@/features/projects/edit-project-screen";
import { ProjectProfileScreen } from "@/features/projects/profile-screen";
import { ApiError } from "@shared/api";
import { createProjectAdmin, readCode } from "@shared/project-admin";
import { createProjectProfiles } from "@shared/project-profile";

import { chooseFrom, menuChoices } from "./helpers/menu";

const mockData: Record<string, unknown> = {};
const mockRouter = {
    push: jest.fn(),
    back: jest.fn(),
    canDismiss: () => true,
    dismissAll: jest.fn(),
};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));
jest.mock("@/features/chats/use-chats", () => ({
    useIsOffline: () => false,
    useOnline: () => new Set(),
}));
jest.mock("@/platform/pick", () => ({
    discard: jest.fn(),
    bytesOf: async () => new Uint8Array(),
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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
        get router() {
            return mockRouter;
        },
        useRouter: () => mockRouter,
        useNavigation: () => ({ isFocused: () => true }),
        Stack: {
            Screen: () => null,
            SearchBar: () => null,
            Toolbar: Object.assign(({ children }: { children: unknown }) => children, { Button }),
        },
    };
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) => screen.queryByRole("button", { name });

let alert: jest.SpyInstance;
beforeEach(() => {
    jest.clearAllMocks();
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
/** Answers the question that is on the screen. */
async function answerWith(text: string) {
    const buttons = alert.mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((one) => one.text === text)!.onPress!());
    await settle();
}

/** `memberRole` as the server has it: the owner is a viewer too. */
const member = (userId: string, userName: string, memberRole = "viewer") => ({
    userId,
    userName,
    memberRole,
    avatarImgPath: "",
    teamId: "t",
    teamName: "Us",
});

/** Ben is an editor, Clara a viewer, Gil a guest. */
function serve(ownerUserId = "me", mine = "viewer", more: Record<string, unknown> = {}) {
    const project: Record<string, unknown> = {
        projectId: 7,
        projectName: "Kiosk launch",
        teamId: "t",
        code: "KSK",
        ownerUserId,
        profileImagePath: null,
        isPrivate: true,
        isHidden: false,
        archived: false,
        workingDays: [1, 2, 3, 4, 5],
        tsCreatedAt: "2026-03-04T10:00:00Z",
        projectLabels: [],
        projectMembers: [
            member("b", "Ben", "editor"),
            member("c", "Clara"),
            member("g", "Gil", "guest"),
            member("me", "Mika", mine),
        ],
        ...more,
    };
    const server = {
        project,
        gone: false,
        openWork: { tasks: 0, milestones: 0 },
        /** What the next changes are answered with. */
        fails: null as ApiError | null,
        /** Who cannot be added. */
        refuses: "",
        asked: [] as string[],
        told: [] as string[],
        renamed: [] as string[],
    };
    const people = () => project.projectMembers as ReturnType<typeof member>[];
    const ask = (what: string, body: unknown) => {
        server.asked.push(`${what} ${JSON.stringify(body)}`);
        if (server.fails) throw server.fails;
        return JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    };
    const api = {
        get: async (path: string) => {
            if (path.endsWith("/remove/")) return { userId: "c", openWork: server.openWork };
            if (server.gone) throw new ApiError("not-found", 404, true);
            return JSON.parse(JSON.stringify(project));
        },
        put: async (path: string, sent: object) => {
            const body = ask(`put ${path}`, sent);
            if (path.endsWith("/member-role/")) {
                project.projectMembers = people().map((one) =>
                    one.userId === body.user_id
                        ? { ...one, memberRole: String(body.member_role) }
                        : one
                );
            }
            for (const [from, to] of [
                ["project_name", "projectName"],
                ["code", "code"],
                ["working_days", "workingDays"],
                ["is_private", "isPrivate"],
                ["is_hidden", "isHidden"],
                ["owner_id", "ownerUserId"],
            ] as const) {
                if (from in body) project[to] = body[from];
            }
        },
        post: async (path: string, sent: object) => {
            const body = ask(`post ${path}`, sent);
            if (path.includes("archive/")) project.archived = path.includes("/archive/");
            if (path.endsWith("/remove/")) {
                project.projectMembers = people().filter((one) => one.userId !== body.user_id);
            }
            if (path.endsWith("/leave/")) server.gone = true;
            if (path.endsWith("/join/")) {
                const id = String(body.attendee_id);
                if (id === server.refuses) throw new ApiError("rejected", 400);
                project.projectMembers = [...people(), member(id, id)];
            }
        },
        putFile: async (path: string, file: { field: string }, fields: object) => {
            ask(`file ${path} ${file.field}`, fields);
        },
    } as never;
    const kept = new Map<string, string>();
    const projectProfiles = createProjectProfiles({
        store: {
            mark: async (key) => kept.get(key) ?? null,
            setMark: async (key, value) => void kept.set(key, value),
        },
        api,
        teamId: "t",
    });
    Object.assign(mockData, {
        projectProfiles,
        projectAdmin: createProjectAdmin({
            api,
            userId: "me",
            changed: (id) => projectProfiles.reread(id),
            renamed: (_, name) => server.renamed.push(name),
            read: async (id) => {
                const answer = await projectProfiles.load(id);
                return answer && answer !== "gone" ? answer.members.map((one) => one.userId) : [];
            },
            days: async (id) => {
                const answer = await projectProfiles.load(id);
                return answer && answer !== "gone" ? answer.workingDays : null;
            },
            tell: (_, users) => server.told.push(...users.map((one) => one.userId)),
        }),
        starter: {
            people: async () => ["b", "c", "x", "y"].map((userId) => ({ userId, name: userId })),
        },
    });
    return server;
}

async function page() {
    await render(<ProjectProfileScreen id={7} />);
    await settle();
}
const MANAGE = /^Manage /;
const OWNERS = /Transfer ownership|rchive project/;

test("the owner has everything", async () => {
    serve();
    await page();
    expect(button("Edit")).toBeOnTheScreen();
    for (const name of ["Ben", "Clara", "Gil"]) {
        expect(menuChoices(`Manage ${name}`)).toEqual(["Editor", "Viewer", "Remove"]);
    }
    // Not of themselves.
    expect(screen.getAllByLabelText(MANAGE, { includeHiddenElements: true })).toHaveLength(3);
    expect(screen.getByLabelText("Gil, Guest")).toBeOnTheScreen();
    expect(button("Add people")).toBeOnTheScreen();
    expect(button(/^Transfer ownership/)).toBeOnTheScreen();
    expect(button("Archive project")).toBeOnTheScreen();
    expect(noButton("Leave project")).toBeNull();
});

test("an editor changes the project and roles, and takes out no other editor", async () => {
    serve("x", "editor");
    await page();
    expect(button("Edit")).toBeOnTheScreen();
    expect(menuChoices("Manage Ben")).toEqual(["Editor", "Viewer"]);
    expect(menuChoices("Manage Clara")).toEqual(["Editor", "Viewer", "Remove"]);
    expect(noButton(OWNERS)).toBeNull();
    expect(button("Leave project")).toBeOnTheScreen();
});

test.each(["viewer", "guest"])("a %s changes nothing", async (role) => {
    serve("b", role);
    await page();
    expect(noButton("Edit")).toBeNull();
    expect(screen.queryByLabelText(MANAGE, { includeHiddenElements: true })).toBeNull();
    expect(noButton(OWNERS)).toBeNull();
    expect(button("Leave project")).toBeOnTheScreen();
});

test("nobody is added to a project of another team", async () => {
    serve("b", "editor", { teamId: "other" });
    await page();
    expect(noButton("Add people")).toBeNull();
    expect(button("Edit")).toBeOnTheScreen();
});

test("a server that does not say whether it is archived is not asked to archive it", async () => {
    serve("me", "viewer", { archived: undefined });
    await page();
    expect(noButton("Archive project")).toBeNull();
    expect(button("Edit")).toBeOnTheScreen();
});

test("a role changes where it is chosen; one that was not taken is as before", async () => {
    const server = serve();
    await page();
    await chooseFrom("Manage Clara", "Editor");
    expect(screen.getByLabelText("Clara, Editor")).toBeOnTheScreen();
    await settle();
    expect(server.asked).toEqual([
        'put /api/v2/project/member-role/ {"project_id":7,"user_id":"c","member_role":"editor"}',
    ]);
    server.fails = new ApiError("forbidden", 403, true);
    await chooseFrom("Manage Ben", "Viewer");
    await settle();
    expect(alert).toHaveBeenLastCalledWith("Ben", "You can’t do this in this project any more.");
    expect(screen.getByLabelText("Ben, Editor")).toBeOnTheScreen();
});

test("somebody is taken out after a question", async () => {
    const server = serve();
    await page();
    await chooseFrom("Manage Clara", "Remove");
    await settle();
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Remove Clara from Kiosk launch?",
        "Clara loses access to Kiosk launch and its chat. They stay in the team and keep their other projects. You can add them back later.",
    ]);
    expect(server.asked).toEqual([]);
    await answerWith("Remove");
    expect(server.asked).toEqual([
        'post /api/v2/project/member/remove/ {"project_id":7,"user_id":"c","unassign_open_tasks":false}',
    ]);
    expect(screen.queryByText("Clara")).toBeNull();
    expect(screen.getByText("Ben")).toBeOnTheScreen();
});

test("the question says what is still open in their name, and asks what becomes of it", async () => {
    const server = serve();
    server.openWork = { tasks: 2, milestones: 1 };
    await page();
    await chooseFrom("Manage Clara", "Remove");
    await settle();
    expect(alert.mock.calls[0]![1]).toMatch(/They have 2 open tasks and 1 milestone\.$/);
    await answerWith("Remove and unassign their open work");
    expect(server.asked[0]).toMatch(/"unassign_open_tasks":true/);
});

test("ownership goes to somebody chosen from the list, and then it can be left", async () => {
    const server = serve();
    await page();
    await fireEvent.press(button(/^Transfer ownership/));
    expect(currentPick()!.options.map((one) => one.name)).toEqual(["Ben", "Clara", "Gil"]);
    await act(async () => currentPick()!.onPick("b"));
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Transfer ownership to Ben?",
        "You’ll become a regular member of this project.",
    ]);
    await answerWith("Transfer");
    expect(server.asked).toEqual(['put /api/v2/project/ {"project_id":7,"owner_id":"b"}']);
    expect(noButton(OWNERS)).toBeNull();
    await fireEvent.press(button("Leave project"));
    await answerWith("Leave");
    expect(server.asked.at(-1)).toBe(
        'post /api/v2/project/leave/ {"team_id":"t","project_id":7,"attendee_id":"me"}'
    );
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
});

test("a project that could not be left stays open", async () => {
    const server = serve("b");
    await page();
    server.fails = new ApiError("offline");
    await fireEvent.press(button("Leave project"));
    await answerWith("Leave");
    expect(alert).toHaveBeenLastCalledWith(
        "Leave project",
        "No connection. Try again when you’re online."
    );
    expect(mockRouter.dismissAll).not.toHaveBeenCalled();
});

test("archiving asks, says so on the page, and is taken back without a question", async () => {
    const server = serve();
    await page();
    await fireEvent.press(button("Archive project"));
    expect(alert.mock.calls[0]![0]).toBe("Archive this project?");
    await answerWith("Archive");
    expect(server.asked).toEqual(["post /api/v2/project/archive/?team_id=t&project_id=7 {}"]);
    expect(screen.getByText("This project is archived")).toBeOnTheScreen();
    expect(noButton("Edit")).toBeNull();
    expect(noButton("Add people")).toBeNull();
    // As on the web: who is in it can still be put right.
    expect(menuChoices("Manage Clara")).toEqual(["Editor", "Viewer", "Remove"]);
    await fireEvent.press(button("Unarchive project"));
    await settle();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(server.asked.at(-1)).toMatch(/unarchive/);
    expect(button("Edit")).toBeOnTheScreen();
});

describe("the form", () => {
    async function form() {
        await render(<EditProjectScreen id={7} />);
        await settle();
    }
    const save = async () => {
        await fireEvent.press(button("Save"));
        await settle();
    };

    test("only what was changed is sent, in one request", async () => {
        const server = serve();
        await form();
        expect(button("Save")).toBeDisabled();
        await fireEvent.changeText(screen.getByLabelText("Project name"), " Kiosk rollout ");
        await fireEvent.changeText(screen.getByLabelText("Code"), "kro");
        expect(screen.getByText("Task numbers start with it: KRO-1.")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("checkbox", { name: "Friday" }));
        await fireEvent.press(screen.getByRole("checkbox", { name: "Sunday" }));
        await save();
        expect(server.asked).toEqual([
            'put /api/v2/project/ {"project_id":7,"project_name":"Kiosk rollout","code":"KRO","working_days":[1,2,3,4,7]}',
        ]);
        expect(server.renamed).toEqual(["Kiosk rollout"]);
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });

    test("working days a colleague changed meanwhile stay; only one's own are applied", async () => {
        const server = serve();
        await form();
        server.project.workingDays = [1, 2, 3, 4, 5, 6];
        await fireEvent.press(screen.getByRole("checkbox", { name: "Friday" }));
        await save();
        expect(server.asked).toEqual([
            'put /api/v2/project/ {"project_id":7,"working_days":[1,2,3,4,6]}',
        ]);
    });

    test("what was changed back is no change", async () => {
        serve();
        await form();
        await fireEvent.press(screen.getByRole("checkbox", { name: "Friday" }));
        expect(button("Save")).toBeEnabled();
        await fireEvent.press(screen.getByRole("checkbox", { name: "Friday" }));
        expect(button("Save")).toBeDisabled();
    });

    test("one working day always stays", async () => {
        serve("me", "viewer", { workingDays: [3] });
        await form();
        expect(screen.getByText("At least one day")).toBeOnTheScreen();
        const day = screen.getByRole("checkbox", { name: "Wednesday" });
        await fireEvent.press(day);
        expect(day).toBeChecked();
        expect(button("Save")).toBeDisabled();
    });

    test("a code that cannot be one is not sent", async () => {
        const server = serve();
        await form();
        await fireEvent.changeText(screen.getByLabelText("Code"), "1");
        await save();
        expect(server.asked).toEqual([]);
        expect(
            screen.getAllByText("Use 2–6 letters or digits, starting with a letter.")
        ).toHaveLength(2);
        expect(mockRouter.back).not.toHaveBeenCalled();
    });

    test("a name that is taken says so, and what was written stays", async () => {
        const server = serve();
        await form();
        await fireEvent.changeText(screen.getByLabelText("Project name"), "Website");
        server.fails = new ApiError("rejected", 409);
        await save();
        expect(
            screen.getByText("Another project in this team already uses that name or code.")
        ).toBeOnTheScreen();
        expect(screen.getByDisplayValue("Website")).toBeOnTheScreen();
        expect(server.renamed).toEqual([]);
    });

    test("only the owner says who can find it, and opening it also shows it", async () => {
        const server = serve("me", "viewer", { isHidden: true });
        await form();
        await fireEvent(screen.getByRole("switch", { name: "Private" }), "valueChange", false);
        await save();
        expect(server.asked).toEqual([
            'put /api/v2/project/ {"project_id":7,"is_private":false,"is_hidden":false}',
        ]);
        await screen.unmount();
        serve("x", "editor");
        await form();
        expect(screen.queryByRole("switch")).toBeNull();
        expect(screen.getByLabelText("Project name")).toBeOnTheScreen();
    });

    test("somebody who may no longer change it cannot save", async () => {
        serve("b");
        await form();
        await fireEvent.changeText(screen.getByLabelText("Project name"), "Mine");
        expect(button("Save")).toBeDisabled();
    });
});

describe("adding people", () => {
    async function sheet() {
        await render(<AddToProjectScreen id={7} />);
        await settle();
    }
    const pick = async (...names: string[]) => {
        for (const name of names) await fireEvent.press(screen.getByLabelText(name));
        await fireEvent.press(button("Add"));
        await settle();
    };

    test("those who are not in it are offered, and each who is added is told", async () => {
        const server = serve("b");
        await sheet();
        expect(screen.queryByLabelText("c")).toBeNull();
        await pick("x", "y");
        expect(server.asked).toEqual(
            ["x", "y"].map(
                (id) =>
                    `post /api/v2/project/join/ {"team_id":"t","project_id":7,"attendee_id":"${id}"}`
            )
        );
        expect(server.told).toEqual(["x", "y"]);
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });

    test("one who was not taken is still chosen, the other is in it", async () => {
        const server = serve();
        server.refuses = "x";
        await sheet();
        await pick("x", "y");
        expect(alert.mock.calls[0]![0]).toBe("Not everyone was added");
        expect(server.told).toEqual(["y"]);
        expect(screen.queryByLabelText("y")).toBeNull();
        expect(screen.getByLabelText("x")).toBeChecked();
        expect(mockRouter.back).not.toHaveBeenCalled();
    });

    test("without a connection nobody was added, and it says so", async () => {
        const server = serve();
        await sheet();
        server.fails = new ApiError("offline");
        await pick("x", "y");
        expect(server.asked).toHaveLength(1);
        expect(alert.mock.calls[0]).toEqual([
            "Nobody was added",
            "You’re offline. Try again when you’re connected.",
        ]);
        expect(server.told).toEqual([]);
    });
});

test("a code is as the server keeps it", () => {
    expect(readCode(" ksk2 ")).toBe("KSK2");
    for (const wrong of ["", "K", "2KS", "K-S", "KIOSKLA", "ほげ"])
        expect(readCode(wrong)).toBeNull();
});
