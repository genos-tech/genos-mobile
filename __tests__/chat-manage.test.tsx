/** Changing a group from its page, over a server that keeps what it is told. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { DeleteGroupScreen } from "@/features/chat-page/delete-group-screen";
import { EditGroupScreen } from "@/features/chat-page/edit-group-screen";
import { ChatProfileScreen } from "@/features/chat-page/profile-screen";
import { currentPick } from "@/features/pick/pick";
import { ApiError } from "@shared/api";
import { createChatAdmin } from "@shared/chat-admin";
import { createChatProfiles } from "@shared/chat-profile";

import { chooseFrom, menuChoices } from "./helpers/menu";

const mockData: Record<string, unknown> = {};
const mockRouter = {
    push: jest.fn(),
    back: jest.fn(),
    canDismiss: () => true,
    dismissAll: jest.fn(),
};
/** What runs when the page is in front again. */
const mockFocus = { run: () => {}, isFocused: true };
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));
jest.mock("@/features/chats/use-chats", () => ({
    useChat: () => null,
    useChats: () => ({ list: null }),
    useIsOffline: () => false,
    useOnline: () => new Set(),
}));
jest.mock("@/features/chats/use-chat-swipe", () => ({ useChatAct: () => jest.fn() }));
jest.mock("@/platform/pick", () => ({
    discard: jest.fn(),
    bytesOf: async () => new Uint8Array([7]),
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
        useNavigation: () => ({ isFocused: () => mockFocus.isFocused }),
        useFocusEffect: (run: () => void) => void (mockFocus.run = run),
        Stack: {
            Screen: () => null,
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
    memberRole,
    user: { userId, userName, avatarImgPath: "" },
});

/** Ben is an editor, Clara and Dan are viewers. "owner": who has the group. */
function serve(ownerId = "me", mine = "viewer", channel: Record<string, unknown> = {}) {
    const chat: Record<string, unknown> = {
        id: "c1",
        kind: 2,
        title: "Design review",
        ownerId,
        isPrivate: true,
        isHidden: false,
        description: "Every Thursday",
        archived: false,
        ...channel,
    };
    const server = {
        chat,
        members: [
            member("me", "Mika", mine),
            member("b", "Ben", "editor"),
            member("c", "Clara"),
            member("d", "Dan"),
        ],
        gone: false,
        /** What the next request is answered with. */
        fails: null as ApiError | null,
        ack: undefined as unknown,
        asked: [] as string[],
        waits: null as Promise<void> | null,
    };
    const ask = (what: string) => {
        server.asked.push(what);
        if (server.fails) throw server.fails;
    };
    const api = {
        get: async () => {
            if (server.gone) throw new ApiError("not-found", 404, true);
            return { channel: { ...chat }, members: [...server.members] };
        },
        patch: async (path: string, body: { member_role: string }) => {
            ask(`patch ${path} ${body.member_role}`);
            await server.waits;
            const id = path.split("/").at(-2);
            server.members = server.members.map((one) =>
                one.userId === id ? { ...one, memberRole: body.member_role } : one
            );
        },
        post: async (path: string) => {
            ask(`post ${path}`);
            chat.archived = path.endsWith("/archive/");
        },
        putFile: async (path: string, file: { field: string; bytes: Uint8Array }) => {
            ask(`put ${path} ${file.field} ${file.bytes.length}`);
            chat.profileImageUrl = "channel_profiles/new.jpg";
        },
        delete: async (path: string, query: { mode: string }) => {
            ask(`delete ${path} ${query.mode}`);
            server.gone = true;
        },
    } as never;
    const send = async (name: string, payload: unknown) => {
        const body = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
        server.asked.push(`${name} ${JSON.stringify(body)}`);
        if (server.ack !== undefined) return server.ack;
        if (name === "channel.member.remove") {
            server.members = server.members.filter((one) => one.userId !== body.user_id);
        }
        if (body.owner_user_id) chat.ownerId = body.owner_user_id;
        for (const [from, to] of [
            ["title", "title"],
            ["description", "description"],
            ["is_private", "isPrivate"],
            ["is_hidden", "isHidden"],
        ] as const) {
            if (from in body) chat[to] = body[from];
        }
        return { ok: true, data: chat };
    };
    const kept = new Map<string, string>();
    const chatProfiles = createChatProfiles({
        store: {
            mark: async (key) => kept.get(key) ?? null,
            setMark: async (key, value) => void kept.set(key, value),
        },
        api,
        teamId: "t",
        listed: () => true,
    });
    Object.assign(mockData, {
        chatProfiles,
        chatAdmin: createChatAdmin({ api, send, changed: (id) => chatProfiles.reread(id) }),
    });
    return server;
}

async function page() {
    await render(<ChatProfileScreen id="c1" />);
    await settle();
}
const MANAGE = /^Manage /;

test("the owner has everything, in the order of the web", async () => {
    serve();
    await page();
    expect(button("Edit")).toBeOnTheScreen();
    expect(menuChoices("Manage Ben")).toEqual(["Editor", "Viewer", "Remove"]);
    expect(menuChoices("Manage Clara")).toEqual(["Editor", "Viewer", "Remove"]);
    // Not of themselves.
    expect(screen.getAllByLabelText(MANAGE, { includeHiddenElements: true })).toHaveLength(3);
    const names = screen
        .getAllByRole("button")
        .map((one) => String(one.props.accessibilityLabel))
        .filter((one) => /ownership|group/.test(one));
    expect(names.map((one) => one.split(",")[0])).toEqual([
        "Transfer ownership",
        "Archive group",
        "Delete group",
    ]);
    expect(noButton("Leave group")).toBeNull();
});

test("an editor changes the group and roles, and takes out viewers only", async () => {
    serve("b", "editor");
    await page();
    expect(button("Edit")).toBeOnTheScreen();
    expect(menuChoices("Manage Clara")).toEqual(["Editor", "Viewer", "Remove"]);
    expect(screen.queryByLabelText("Manage Ben", { includeHiddenElements: true })).toBeNull();
    expect(noButton(/Transfer ownership|Archive group|Delete group/)).toBeNull();
    expect(button("Leave group")).toBeOnTheScreen();
});

test("an editor can change another editor's role, but not take them out", async () => {
    serve("d", "editor");
    await page();
    expect(menuChoices("Manage Ben")).toEqual(["Editor", "Viewer"]);
});

test("everyone else sees none of it", async () => {
    serve("b");
    await page();
    expect(noButton("Edit")).toBeNull();
    expect(screen.queryByLabelText(MANAGE, { includeHiddenElements: true })).toBeNull();
    expect(noButton(/Transfer ownership|Archive group|Delete group/)).toBeNull();
    expect(screen.getByLabelText("Clara, Viewer")).toBeOnTheScreen();
});

test("a role changes where it is chosen, and choosing the same one asks nothing", async () => {
    const server = serve();
    await page();
    await chooseFrom("Manage Clara", "Viewer");
    expect(server.asked).toEqual([]);
    await chooseFrom("Manage Clara", "Editor");
    // Before the server has said so.
    expect(screen.getByLabelText("Clara, Editor")).toBeOnTheScreen();
    await settle();
    expect(server.asked).toEqual(["patch /api/v3/channels/c1/members/c/ editor"]);
    expect(screen.getByLabelText("Clara, Editor")).toBeOnTheScreen();
    expect(alert).not.toHaveBeenCalled();
});

test("a role that was not taken is as before, and the reason is said", async () => {
    const server = serve();
    await page();
    for (const [error, said] of [
        [new ApiError("forbidden", 403, true), "You can’t do this in this chat any more."],
        [new ApiError("offline"), "No connection. Try again when you’re online."],
        [new ApiError("server", 500), "Couldn’t change that member’s role."],
    ] as const) {
        server.fails = error;
        await chooseFrom("Manage Clara", "Editor");
        await settle();
        expect(alert).toHaveBeenLastCalledWith("Clara", said);
        expect(screen.getByLabelText("Clara, Viewer")).toBeOnTheScreen();
    }
});

test("a slow answer for one person keeps nobody from the next", async () => {
    const server = serve();
    await page();
    let answer = () => {};
    server.waits = new Promise((done) => (answer = done));
    await chooseFrom("Manage Clara", "Editor");
    await chooseFrom("Manage Dan", "Editor");
    expect(server.asked).toHaveLength(2);
    expect(screen.getByLabelText("Clara, Editor")).toBeOnTheScreen();
    expect(screen.getByLabelText("Dan, Editor")).toBeOnTheScreen();
    answer();
    await settle();
    expect(screen.getByLabelText("Clara, Editor")).toBeOnTheScreen();
    expect(screen.getByLabelText("Dan, Editor")).toBeOnTheScreen();
});

test("a screen reader opens the menu from the row", async () => {
    serve();
    await page();
    const row = screen.getByLabelText("Clara, Viewer");
    expect(row.props.accessibilityActions).toEqual([{ name: "manage", label: "Manage Clara" }]);
});

test("somebody is taken out after a question", async () => {
    const server = serve();
    await page();
    await chooseFrom("Manage Clara", "Remove");
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Remove Clara from Design review?",
        "Clara will no longer see or get messages from Design review. Past messages stay. You can add them back later.",
    ]);
    expect(server.asked).toEqual([]);
    await answerWith("Remove");
    expect(server.asked).toEqual([
        'channel.member.remove {"channel_id":"c1","channel_kind":2,"user_id":"c"}',
    ]);
    expect(screen.queryByText("Clara")).toBeNull();
    expect(screen.getByText("Dan")).toBeOnTheScreen();
});

test("in a chat of several people only its creator takes people out, and nothing else", async () => {
    serve("me", "viewer", { kind: 4, title: "" });
    await page();
    expect(menuChoices("Manage Ben")).toEqual(["Remove"]);
    expect(noButton("Edit")).toBeNull();
    expect(noButton(/Transfer ownership|Archive group|Delete group/)).toBeNull();
    await chooseFrom("Manage Ben", "Remove");
    expect(alert.mock.calls[0]![0]).toBe("Remove Ben from this conversation?");
});

test("ownership goes to somebody chosen from the list, and then it can be left", async () => {
    const server = serve();
    await page();
    await fireEvent.press(button(/^Transfer ownership/));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/pick");
    expect(currentPick()!.options.map((one) => one.name)).toEqual(["Ben", "Clara", "Dan"]);
    await act(async () => currentPick()!.onPick("b"));
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Transfer ownership to Ben?",
        "You’ll become a regular member of this group.",
    ]);
    await answerWith("Transfer");
    expect(server.asked).toEqual([
        'channel.update {"channel_id":"c1","channel_kind":2,"owner_user_id":"b"}',
    ]);
    expect(screen.getByLabelText("Ben, Owner")).toBeOnTheScreen();
    expect(noButton(/Transfer ownership/)).toBeNull();
    expect(noButton("Edit")).toBeNull();
    expect(button("Leave group")).toBeOnTheScreen();
});

test("alone in a group there is nobody to give it to", async () => {
    const server = serve();
    server.members = server.members.slice(0, 1);
    await page();
    expect(noButton(/Transfer ownership/)).toBeNull();
    expect(screen.getByLabelText(/No other members to transfer/)).toBeOnTheScreen();
});

test("archiving asks, and putting it back does not", async () => {
    const server = serve();
    await page();
    await fireEvent.press(button("Archive group"));
    expect(alert.mock.calls[0]![0]).toBe("Archive this group?");
    await answerWith("Archive");
    expect(screen.getByText("This group is archived")).toBeOnTheScreen();
    // Nothing that the server would refuse.
    expect(noButton("Edit")).toBeNull();
    expect(noButton(/Transfer ownership/)).toBeNull();
    expect(button("Delete group")).toBeOnTheScreen();
    await fireEvent.press(button("Unarchive group"));
    await settle();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("This group is archived")).toBeNull();
    expect(server.asked).toEqual([
        "post /api/v3/channels/c1/archive/",
        "post /api/v3/channels/c1/unarchive/",
    ]);
});

const sheet = async () => {
    const drawn = await render(<DeleteGroupScreen id="c1" />);
    await settle();
    return drawn;
};

test("deleted so that it can be brought back: the sheet goes, then the page", async () => {
    const server = serve();
    await page();
    await fireEvent.press(button("Delete group"));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/delete-group?chat=c1");
    mockFocus.isFocused = false;
    await screen.unmount();

    // Its page is still there under it.
    await render(
        <>
            <ChatProfileScreen id="c1" />
            <DeleteGroupScreen id="c1" />
        </>
    );
    await settle();
    await fireEvent.press(button("Delete group"));
    await fireEvent.press(button("Delete"));
    await settle();
    expect(server.asked).toEqual(["delete /api/v3/channels/c1/ soft"]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.dismissAll).not.toHaveBeenCalled();
    mockFocus.isFocused = true;
    mockFocus.run();
    mockFocus.run();
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
});

test("deleting for good wants the group's name", async () => {
    const server = serve();
    await sheet();
    expect(screen.getByRole("radio", { name: "Delete" })).toBeSelected();
    expect(screen.queryByLabelText("Type “Design review” to delete it")).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Delete permanently" }));
    const go = () => button("Delete permanently");
    expect(go()).toBeDisabled();
    const field = screen.getByLabelText("Type “Design review” to delete it");
    await fireEvent.changeText(field, "design review");
    expect(go()).toBeDisabled();
    await fireEvent.changeText(field, "Design review ");
    expect(go()).toBeEnabled();
    await fireEvent.press(go());
    await settle();
    expect(server.asked).toEqual(["delete /api/v3/channels/c1/ hard"]);
});

test("a group that could not be deleted: the sheet stays, with what was typed", async () => {
    const server = serve();
    await sheet();
    server.fails = new ApiError("server", 500);
    await fireEvent.press(button("Delete"));
    await settle();
    expect(screen.getByText("Couldn’t delete the group. Please try again.")).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test("instead of deleting it can be archived, unless it is", async () => {
    serve();
    await render(
        <>
            <ChatProfileScreen id="c1" />
            <DeleteGroupScreen id="c1" />
        </>
    );
    await settle();
    await fireEvent.press(button("Delete group"));
    await fireEvent.press(button("Archive instead"));
    await settle();
    expect(alert.mock.calls[0]![0]).toBe("Archive this group?");
    await screen.unmount();
    serve("me", "viewer", { archived: true });
    await sheet();
    expect(noButton("Archive instead")).toBeNull();
});

const form = async () => {
    await render(<EditGroupScreen id="c1" />);
    await settle();
};

test("the form sends only what is different, in one message", async () => {
    const server = serve();
    await form();
    expect(button("Save")).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Group name"), "  Design  ");
    await fireEvent(screen.getByLabelText("Hidden"), "valueChange", true);
    await fireEvent.press(button("Save"));
    await settle();
    expect(server.asked).toEqual([
        'channel.update {"channel_id":"c1","channel_kind":2,"title":"Design","is_hidden":true}',
    ]);
    expect(mockRouter.back).toHaveBeenCalled();
});

test("an open group cannot be hidden, and opening one shows it again", async () => {
    const server = serve("me", "viewer", { isHidden: true });
    await form();
    await fireEvent(screen.getByLabelText("Private"), "valueChange", false);
    const hidden = screen.getByLabelText("Hidden");
    expect(hidden.props.value).toBe(false);
    expect(hidden).toBeDisabled();
    expect(screen.getByText("Turn on Private to hide it.")).toBeOnTheScreen();
    await fireEvent.press(button("Save"));
    await settle();
    expect(server.asked[0]).toContain('"is_private":false,"is_hidden":false');
});

test("a group with people of another team has no switch to open it", async () => {
    serve("me", "viewer", { isExternal: true });
    await form();
    expect(screen.queryByLabelText("Private")).toBeNull();
    expect(screen.getByLabelText("Hidden")).toBeOnTheScreen();
});

test("a name is not empty, and nothing written is lost when it is not saved", async () => {
    const server = serve();
    await form();
    await fireEvent.changeText(screen.getByLabelText("Group name"), " ");
    await fireEvent.press(button("Save"));
    expect(screen.getByText("Name cannot be empty.")).toBeOnTheScreen();
    expect(server.asked).toEqual([]);
    server.ack = null;
    await fireEvent.changeText(screen.getByLabelText("Group name"), "New");
    await fireEvent.press(button("Save"));
    await settle();
    expect(screen.getByText("No connection. What you wrote is still here.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Group name").props.value).toBe("New");
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test("who lost the right to it meanwhile cannot save", async () => {
    const server = serve();
    await form();
    await fireEvent.changeText(screen.getByLabelText("Description"), "");
    server.ack = { ok: false, code: "BACKEND_ERROR", api_refusal: true };
    server.chat.ownerId = "b";
    await fireEvent.press(button("Save"));
    await settle();
    expect(screen.getByText("You can’t do this in this chat any more.")).toBeOnTheScreen();
    expect(button("Save")).toBeDisabled();
});
