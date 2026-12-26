import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import { ChatProfileScreen } from "@/features/chat-page/profile-screen";
import { type Api, ApiError } from "@shared/api";
import { createChatProfiles, readChatProfile } from "@shared/chat-profile";
import { type Chat, type ChatList, createChats } from "@shared/chats";

const mockData: Record<string, unknown> = {};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));

const member = (id: string, name: string, more = {}) => ({
    id: `row-${id}`,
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
    const profiles = createChatProfiles({ store, api: { get } as unknown as Api });
    const send = jest.fn(async () => ({ ok: true }) as unknown);
    const chats = createChats({
        store: {
            ...store,
            chats: async () => (row ? [row] : []),
            drafts: async () => ({}),
            setDraft: async () => {},
            putChats: async () => {},
            unreadAfter: async () => null,
        },
        api: null,
        userId: "me",
        teamId: "t",
        send,
    });
    await chats.open();
    Object.assign(mockData, { chatProfiles: profiles, chats, userId: "me" });
    return { kept, get, profiles, chats, send };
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
    expect(screen.getByLabelText("Mika (you)")).toBeOnTheScreen();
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
    await fireEvent.press(screen.getByRole("button", { name: "Show all 200" }));
    expect(screen.getByText("P 1008")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Show all 200" })).toBeNull();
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

test("a project's chat leads to the project, which has its members", async () => {
    await use([answer({ kind: 3, projectId: 7 })]);
    await show();
    expect(screen.queryByText("Members")).toBeNull();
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
    const said = "Messages older than 90 days are hidden on your plan.";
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
