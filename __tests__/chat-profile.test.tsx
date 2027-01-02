import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { Alert } from "react-native";

import { UndoBar } from "@/components/undo";
import { ChatProfileScreen } from "@/features/chat-page/profile-screen";
import { en } from "@/i18n/en";
import { type Api, ApiError } from "@shared/api";
import { createChatMembers, leaving } from "@shared/chat-members";
import { createChatProfiles, readChatProfile } from "@shared/chat-profile";
import { chatName } from "@shared/chat-row";
import { type Chat, type ChatList, createChats } from "@shared/chats";

const mockPage = { isFocused: jest.fn(() => true) };
const mockData: Record<string, unknown> = {};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-router", () => ({
    useNavigation: () => mockPage,
    useFocusEffect: () => {},
    router: { push: jest.fn(), canDismiss: () => true, dismissAll: jest.fn() },
    Stack: {
        Screen: () => null,
        Toolbar: Object.assign(() => null, { Button: () => null }),
    },
}));

/** As the server sends it: everyone who is no editor is a viewer, the owner too. */
const member = (id: string, name: string, more = {}) => ({
    id: `row-${id}`,
    memberRole: "viewer",
    userId: id,
    user: { userId: id, userName: name, userEmail: `${id}@example.test`, avatarImgPath: "" },
    ...more,
});
const group = {
    id: "c1",
    kind: 2,
    title: "Design review",
    ownerId: "o",
    isPrivate: true,
    description: "Every Thursday",
    tsCreated: "2026-03-04T10:00:00Z",
    archived: false,
    unreadCount: 0,
    latestMessage: null,
};
const people = [member("me", "Mika"), member("b", "Ben"), member("o", "Clara")];
const answer = (channel: object = {}, members: object[] = people) => ({
    channel: { ...group, ...channel },
    members,
});

/** What the server says of the list, the pins and the mutes. */
const listAnswer = { pins: [], muted_chats: [], channels: [] as object[] };
let stop = () => {};
afterEach(() => {
    stop();
    listAnswer.channels = [];
});

/** The page's data over a server that gives these answers, one after the other. */
async function use(answers: unknown[], row: Chat | null = group as unknown as Chat) {
    const kept = new Map<string, string>();
    const store = {
        mark: async (key: string) => kept.get(key) ?? null,
        setMark: async (key: string, value: string) => void kept.set(key, value),
    };
    const get = jest.fn(async (_path: string) => {
        const next = answers.length > 1 ? answers.shift() : answers[0];
        if (next instanceof Error) throw next;
        return next;
    });
    const profiles = createChatProfiles({
        store,
        api: { get } as unknown as Api,
        teamId: "t",
        listed: () => row !== null,
    });
    const send = jest.fn(async () => ({ ok: true }) as unknown);
    const post = jest.fn(async () => {});
    const remove = jest.fn(async () => {});
    const chats = createChats({
        store: {
            ...store,
            chats: async () => (row ? [row] : []),
            drafts: async () => ({}),
            setDraft: async () => {},
            putChats: async () => {},
            unreadAfter: async () => null,
        },
        api: {
            post,
            delete: remove,
            get: async () => ({ pins: [], muted_chats: [], channels: [] }),
        } as unknown as Api,
        userId: "me",
        teamId: "t",
        send,
    });
    await chats.open();
    stop = () => chats.stop();
    const chatMembers = createChatMembers({
        send,
        userId: "me",
        read: async () => [],
        tell: () => {},
    });
    Object.assign(mockData, { chatProfiles: profiles, chats, chatMembers, userId: "me" });
    return { kept, get, profiles, chats, send, post, remove };
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
async function show() {
    await render(<ChatProfileScreen id="c1" />);
    await settle();
}
const namesOf = (list: ChatList, name: "pinned" | "muted") => [...list[name]];

test("only what the page shows is kept of the members, the owner first", async () => {
    const { profiles, kept, get } = await use([answer()]);
    const read = await profiles.load("c1");
    expect(get).toHaveBeenCalledWith("/api/v3/channels/c1/");
    expect(read).toMatchObject({
        members: [{ name: "Clara" }, { name: "Ben" }, { name: "Mika" }],
    });
    expect(kept.get("chat-profile:c1")).not.toContain("example.test");
    expect(await profiles.kept("c1")).toEqual(read);
});

test("a chat this person may no longer see is not kept; another refusal says nothing", async () => {
    const { profiles } = await use([
        answer(),
        new ApiError("forbidden", 403, false),
        new ApiError("not-found", 404, true),
    ]);
    await profiles.load("c1");
    await expect(profiles.load("c1")).rejects.toThrow();
    expect(await profiles.kept("c1")).not.toBeNull();
    expect(await profiles.load("c1")).toBe("gone");
    expect(await profiles.kept("c1")).toBeNull();
});

test("a group: what it is, who owns it, who I am", async () => {
    await use([answer()]);
    await show();
    expect(screen.getByRole("header", { name: "Design review" })).toBeOnTheScreen();
    expect(screen.getByText("Private")).toBeOnTheScreen();
    expect(screen.getByText("Every Thursday")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Members, 3" })).toBeOnTheScreen();
    expect(screen.getByLabelText("Clara, Owner")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika (you), Member")).toBeOnTheScreen();
    expect(screen.getByLabelText("Created, Mar 4, 2026")).toBeOnTheScreen();
});

test("mute and pin are switches that show their state, and go back when it did not work", async () => {
    const { chats, send } = await use([answer()]);
    await show();
    const pin = () => screen.getByRole("switch", { name: "Pin in the chat list" });
    expect(pin()).not.toBeChecked();
    await fireEvent.press(pin());
    await settle();
    expect(send).toHaveBeenCalledWith("pin.add", { channel_id: "c1" });
    expect(pin()).toBeChecked();
    expect(namesOf(chats.get(), "pinned")).toEqual(["c1"]);
    // There is no server for mutes here.
    await fireEvent.press(screen.getByRole("switch", { name: "Mute" }));
    await settle();
    expect(screen.getByRole("switch", { name: "Mute" })).not.toBeChecked();
});

test("of many members the first are shown, and the rest when asked for", async () => {
    const many = Array.from({ length: 200 }, (_, i) => member(`p${i}`, `P ${1000 + i}`));
    await use([answer({}, many)]);
    await show();
    expect(screen.getByText("P 1007")).toBeOnTheScreen();
    expect(screen.queryByText("P 1008")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Show all (200), Members" }));
    expect(screen.getByText("P 1008")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Show less, Members" }));
    expect(screen.queryByText("P 1008")).toBeNull();
});

test("a direct chat is its person: no list of members", async () => {
    const direct = { kind: 1, title: "", dmPartner: { userId: "b", userName: "Ben" } };
    await use([answer({ ...direct, isPrivate: false })], { ...group, ...direct } as never);
    await show();
    expect(screen.getByRole("header", { name: "Ben" })).toBeOnTheScreen();
    expect(screen.queryByText("Members")).toBeNull();
    expect(screen.queryByText("Created")).toBeNull();
    expect(screen.getByRole("switch", { name: "Mute" })).toBeOnTheScreen();
});

test("a project's chat shows its people, and leads to the project", async () => {
    await use([answer({ kind: 3, projectId: 7 })]);
    await show();
    expect(screen.getByText("Members")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Clara/ })).toBeOnTheScreen();
    // What somebody may do in the project is said on its page only.
    expect(screen.queryByText("Owner")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add people" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "About this project" }));
    expect(router.push).toHaveBeenCalledWith("/project/7/profile");
});

test("an archived chat says so, and has nothing to set", async () => {
    await use([answer({ archived: true })], null);
    await show();
    expect(screen.getByText("This group is archived")).toBeOnTheScreen();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByLabelText("Clara, Owner")).toBeOnTheScreen();
});

test("messages that the plan hides are named, without a price or a link", async () => {
    const { kept } = await use([answer()]);
    kept.set("chat-history:c1", "90");
    await show();
    const said = "Messages older than 90 days are hidden.";
    expect(screen.getByText(said)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: said })).toBeNull();
});

test("without a network the list's row says what it can, and the members can be tried again", async () => {
    await use([new ApiError("offline"), answer()]);
    await show();
    expect(screen.getByRole("header", { name: "Design review" })).toBeOnTheScreen();
    expect(screen.getByText("Couldn’t load the members")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByLabelText("Clara, Owner")).toBeOnTheScreen();
});

test("somebody joins while the page is open: it is read again", async () => {
    const { profiles } = await use([answer(), answer({}, [...people, member("n", "Nadia")])]);
    await show();
    expect(screen.queryByText("Nadia")).toBeNull();
    await act(async () => profiles.onEvent("channel.member_added", { channelId: "other" }));
    await settle();
    expect(screen.queryByText("Nadia")).toBeNull();
    await act(async () => profiles.onEvent("channel.member_added", { channelId: "c1" }));
    await settle();
    expect(screen.getByText("Nadia")).toBeOnTheScreen();
});

test("a chat that is gone says so", async () => {
    await use([new ApiError("not-found", 404, true)], null);
    await show();
    expect(screen.getByText("This chat isn’t available")).toBeOnTheScreen();
});

test("a row of the chat list says nothing about who is in it", () => {
    expect(readChatProfile(group).members).toBeNull();
});

const PINS = { list: [], hidden: 0, limit: 50 };
test("from a direct chat's page one reaches the person, where they are blocked", async () => {
    const direct = { id: "c1", kind: 1, dmPartner: { userId: "b", userName: "Ben" } };
    await use([{ channel: direct, members: [] }], direct as unknown as Chat);
    await show();
    await fireEvent.press(screen.getByRole("button", { name: "Profile" }));
    expect(router.push).toHaveBeenCalledWith("/person/b?name=Ben");
    // Next to it what was pinned in the chat.
    await screen.unmount();
    Object.assign(mockData, {
        chatPins: {
            subscribe: () => () => {},
            get: () => PINS,
            watch: () => () => {},
            failed: () => false,
        },
    });
    await show();
    expect(screen.getByRole("button", { name: /^Pinned messages/ })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Profile" })).toBeOnTheScreen();
    delete mockData.chatPins;
});

test("a chat of several people has nobody's role, only who started it", async () => {
    await use([answer({ kind: 4 })], null);
    await show();
    expect(screen.getByLabelText("Clara, Creator")).toBeOnTheScreen();
    expect(screen.getByLabelText("Ben")).toBeOnTheScreen();
    expect(screen.queryByText("Member")).toBeNull();
    expect(screen.getByRole("button", { name: "Add people" })).toBeOnTheScreen();
});

test("others are brought in from the page, until the chat has as many as it can", async () => {
    const add = () => screen.queryByRole("button", { name: "Add people" });
    await use([answer()]);
    const page = await render(<ChatProfileScreen id="c1" />);
    await settle();
    await fireEvent.press(add()!);
    expect(router.push).toHaveBeenCalledWith("/add-people?chat=c1");
    await page.unmount();

    const ten = [...people, ..."1234567"].map((one) =>
        typeof one === "string" ? member(one, `Person ${one}`) : one
    );
    await use([answer({ kind: 4 }, ten)], null);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    expect(add()).toBeNull();
    expect(
        screen.getByLabelText("This conversation has the maximum of 10 people.")
    ).toBeOnTheScreen();
});

test("who can leave, and what it means for them", () => {
    const of = (channel: object, me = "me") => {
        const { channel: raw, members } = answer(channel);
        return leaving(readChatProfile(raw, members), me);
    };
    expect(of({})).toBe("private");
    expect(of({ isPrivate: false })).toBe("public");
    expect(of({}, "o")).toBe("owner");
    expect(of({ kind: 4 })).toBe("people");
    expect(of({ kind: 4 }, "o")).toBe("creator");
    expect(of({}, "somebody")).toBeNull();
    expect(of({ kind: 1 })).toBeNull();
    expect(of({ kind: 3 })).toBeNull();
});

test("leaving asks first, then goes back to the list; when it fails the page stays", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { send } = await use([answer()]);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    const leave = async () => {
        await fireEvent.press(screen.getByRole("button", { name: "Leave group" }));
        const [title, , buttons] = alert.mock.calls.at(-1)!;
        expect(title).toBe("Leave group?");
        return () => act(async () => buttons![1]!.onPress!());
    };
    const yes = await leave();
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(null);
    await yes();
    expect(alert.mock.calls.at(-1)![0]).toBe("No connection");
    expect(router.dismissAll).not.toHaveBeenCalled();
    await (
        await leave()
    )();
    expect(send).toHaveBeenLastCalledWith("channel.member.remove", {
        channel_id: "c1",
        channel_kind: 2,
        user_id: "me",
    });
    expect(router.dismissAll).toHaveBeenCalledTimes(1);
    alert.mockRestore();
});

test("the owner of a group reads how to leave it", async () => {
    await use([answer({ ownerId: "me" })]);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    expect(screen.queryByRole("button", { name: "Leave group" })).toBeNull();
    expect(screen.getByLabelText(/To leave the group, transfer it first\.$/)).toBeOnTheScreen();
});

test("a direct chat is taken out of the list at once, and comes back", async () => {
    const row = { ...group, kind: 1, title: "", dmPartner: { userId: "b", userName: "Ben" } };
    const { chats, post, remove } = await use([answer(row)], row as unknown as Chat);
    await render(
        <>
            <ChatProfileScreen id="c1" />
            <UndoBar over={0} />
        </>
    );
    await settle();
    expect(screen.queryByRole("button", { name: /^Leave/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: /^Remove from the list/ }));
    expect(chats.get().chats).toEqual([]);
    expect(post).toHaveBeenCalledWith("/api/v3/channels/c1/hide/", {});
    await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
    await settle();
    expect(remove).toHaveBeenCalledWith("/api/v3/channels/c1/hide/");
});

test("a chat that could not be taken out is back in the list", async () => {
    const { chats, post } = await use([answer()]);
    post.mockRejectedValueOnce(new ApiError("server", 500));
    const done = chats.hide("c1");
    expect(chats.get().chats).toEqual([]);
    expect(await done).toBe("refused");
    expect(chats.get().chats.map((chat) => chat.id)).toEqual(["c1"]);
});

const bare = (api: object, listed = false) =>
    createChatProfiles({
        store: { mark: async () => null, setMark: async () => {} },
        api: api as Api,
        teamId: "t",
        listed: () => listed,
    });

test("the chat of an archived project is archived; the project is only asked when it is not listed", async () => {
    const chat = answer({ kind: 3, projectId: 7 });
    const get = jest.fn(async (path: string) =>
        path.startsWith("/api/v2/project/profile/") ? { projectId: 7, archived: true } : chat
    );
    expect(await bare({ get }).load("c1")).toMatchObject({ archived: true });
    get.mockClear();
    expect(await bare({ get }, true).load("c1")).toMatchObject({ archived: false });
    expect(get).toHaveBeenCalledTimes(1);
});

test("a chat this team shares is not one that another team shares with it", async () => {
    const shared = (teamId: string) =>
        bare({
            get: async () => answer({ isExternal: true, teamId, hostTeamName: "Acme" }),
        }).load("c1");
    expect(await shared("t")).toMatchObject({ hostTeam: "", external: true });
    expect(await shared("other")).toMatchObject({ hostTeam: "Acme" });
});

test("before the server answers, a chat of several people has the name it has in the list", async () => {
    const row = { ...group, kind: 4, title: "", members: [...people] };
    await use([new ApiError("offline")], row as unknown as Chat);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    expect(
        screen.getByText(chatName(row as unknown as Chat, "me", en.chats.row))
    ).toBeOnTheScreen();
    expect(screen.queryByText(en.chats.row.unnamed)).toBeNull();
});

test("a page that was read without a network is read again when it is back", async () => {
    const { profiles } = await use([new ApiError("offline"), answer()]);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    expect(screen.queryByLabelText("Clara, Owner")).toBeNull();
    await act(async () => profiles.onConnected());
    await settle();
    expect(screen.getByLabelText("Clara, Owner")).toBeOnTheScreen();
});

test("an answer from before a chat was taken out does not bring it back", async () => {
    const { chats, post } = await use([answer()]);
    let hid = () => {};
    post.mockImplementationOnce(() => new Promise<void>((done) => (hid = done)));
    listAnswer.channels = [group];
    const done = chats.hide("c1");
    await chats.refresh();
    expect(chats.get().chats).toEqual([]);
    hid();
    expect(await done).toBe("done");
    expect(chats.get().chats).toEqual([]);
});

test("what could not be taken out offers no way back, and says why", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const row = { ...group, kind: 1, title: "", dmPartner: { userId: "b", userName: "Ben" } };
    const { post } = await use([answer(row)], row as unknown as Chat);
    post.mockRejectedValueOnce(new ApiError("offline"));
    await render(
        <>
            <ChatProfileScreen id="c1" />
            <UndoBar over={0} />
        </>
    );
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: /^Remove from the list/ }));
    await settle();
    expect(alert).toHaveBeenCalledWith("No connection", expect.any(String));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    alert.mockRestore();
});

test("someone who went on to another screen is not taken away from it", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    jest.mocked(router.dismissAll).mockClear();
    await use([answer()]);
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Leave group" }));
    mockPage.isFocused.mockReturnValueOnce(false);
    await act(async () => alert.mock.calls.at(-1)![2]![1]!.onPress!());
    expect(router.dismissAll).not.toHaveBeenCalled();
    alert.mockRestore();
});

test("the page of a direct chat is there at once: it lists nobody", async () => {
    const row = { ...group, kind: 1, title: "", dmPartner: { userId: "b", userName: "Ben" } };
    await use([new Promise(() => {})], row as unknown as Chat);
    const ready = jest.fn();
    await render(<ChatProfileScreen id="c1" onReady={ready} />);
    await settle();
    expect(ready).toHaveBeenCalled();
    expect(screen.queryByText("Members")).toBeNull();
});
