import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { ChatListScreen } from "@/features/chats/chat-list-screen";
import { type DataState, retryData, useDataState } from "@/features/data/data";
import { type Api, ApiError } from "@shared/api";
import { chatRow } from "@shared/chat-row";
import { type Chat, createChats } from "@shared/chats";
import { createPresence, type Presence } from "@shared/presence";
import type { Message } from "@shared/messages";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
    useRouter: () => mockRouter,
    get router() {
        return mockRouter;
    },
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
}));
const mockRouter = { push: mockPush };
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
// Every call is one row drawn.
jest.mock("@shared/chat-row", () => {
    const actual = jest.requireActual("@shared/chat-row");
    return { ...actual, chatRow: jest.fn(actual.chatRow) };
});

const START = Date.now();
const message = (id: string, minutesAgo: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START - minutesAgo * 60_000).toISOString();
    return {
        id: `${id}-${minutesAgo}`,
        channelId: id,
        seq: 1_000 - minutesAgo,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben Okafor" },
        body: [{ type: "paragraph", content: [{ type: "text", text: `Text of ${id}` }] }],
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const chat = (id: string, minutesAgo: number, over: Partial<Chat> = {}): Chat => ({
    id,
    kind: 2,
    title: `Chat ${id}`,
    unreadCount: 0,
    latestMessage: message(id, minutesAgo),
    tsCreated: new Date(START).toISOString(),
    ...over,
});

const lists: ReturnType<typeof createChats>[] = [];
const seen: Presence[] = [];
afterEach(() => {
    lists.splice(0).forEach((list) => list.stop());
    seen.splice(0).forEach((presence) => presence.stop());
});
/** The ids of the pinned and the muted chats on the server. */
const marked = { pins: [] as string[], muted: [] as string[], offline: false };
beforeEach(() => Object.assign(marked, { pins: [], muted: [], offline: false }));
beforeEach(() => jest.clearAllMocks());

function setup(answer: () => Chat[]) {
    const marks = new Map<string, string>();
    const chats = createChats({
        store: {
            chats: async () => [],
            drafts: async () => ({}),
            setDraft: async () => {},
            putChats: async () => {},
            mark: async (key) => marks.get(key) ?? null,
            setMark: async (key, value) => void marks.set(key, value),
            unreadAfter: async () => null,
        },
        api: {
            post: async () => {
                if (marked.offline) throw new ApiError("offline");
            },
            delete: async () => {
                if (marked.offline) throw new ApiError("offline");
            },
            get: async (path: string) => {
                if (path === "/api/v3/pins/") {
                    return { pins: marked.pins.map((channelId) => ({ channelId })) };
                }
                if (path === "/api/v2/user/notification-preferences/") {
                    return { muted_chats: marked.muted.map((chat_id) => ({ chat_id })) };
                }
                return { channels: answer() };
            },
        } as unknown as Api,
        userId: "me",
        teamId: "t",
    });
    lists.push(chats);
    const presence = createPresence();
    seen.push(presence);
    const state = { status: "ready", data: { chats, presence } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    return Object.assign(chats, { presence });
}

const names = () =>
    screen
        .getAllByRole("button")
        .map((button) => String(button.props.accessibilityLabel ?? ""))
        .filter((label) => label.startsWith("Chat "))
        .map((label) => label.split(".")[0]);

test("loading, then the chats; a row says everything in one name and opens its chat", async () => {
    const chats = setup(() => [
        chat("a", 5, { unreadCount: 2, mentioned: true }),
        chat("b", 60 * 24 * 2),
    ]);
    await render(<ChatListScreen />);
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    await act(() => chats.refresh());
    expect(names()).toEqual(["Chat a", "Chat b"]);
    const row = screen.getByRole("button", { name: /^Chat a\. Group chat\. 2 unread\. / });
    expect(row.props.accessibilityLabel).toContain("Ben: Text of a");
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith("/chat/a");
});

test("filters change what is shown, and an empty one says so", async () => {
    const chats = setup(() => [chat("a", 5, { unreadCount: 2 }), chat("b", 6), chat("c", 7)]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    await fireEvent.press(screen.getByRole("button", { name: "Unread" }));
    expect(names()).toEqual(["Chat a"]);
    expect(screen.getByRole("button", { name: "Unread" })).toBeSelected();
    await fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByText("No chats here")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "All" }));
    expect(names()).toHaveLength(3);
});

test("no chats at all", async () => {
    const chats = setup(() => []);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(screen.getByText("No chats yet")).toBeOnTheScreen();
});

test("a failure says so, and trying again shows it is under way", async () => {
    let up = false;
    const chats = setup(() => {
        if (!up) throw new ApiError("offline");
        return [chat("a", 5)];
    });
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(screen.getByText("Couldn’t load your chats")).toBeOnTheScreen();
    up = true;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /^Chat a/ })).toBeOnTheScreen();
});

test("a device copy that cannot be opened can be tried again", async () => {
    jest.mocked(useDataState).mockReturnValue({ status: "failed" });
    await render(<ChatListScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retryData).toHaveBeenCalled();
});

test("offline, the chats stay, with the time they are from", async () => {
    const chats = setup(() => [chat("a", 5)]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(screen.queryByText(/^Offline/)).toBeNull();
    await act(async () => {
        chats.onDropped();
        chats.onOffline();
    });
    expect(screen.getByText(/^Offline\. Chats as of \d/)).toBeOnTheScreen();
    expect(names()).toEqual(["Chat a"]);
});

test("one new message draws one row, however many chats there are", async () => {
    const many = Array.from({ length: 300 }, (_, i) => chat(`n${i}`, i + 1));
    const chats = setup(() => many);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    const drawn = jest.mocked(chatRow).mock.calls.length;
    // Only what is on the screen and a little more.
    expect(drawn).toBeLessThan(50);
    jest.mocked(chatRow).mockClear();
    await act(async () => chats.onEvent("message.created", message("n3", 0)));
    expect(names()[0]).toBe("Chat n3");
    expect(chatRow).toHaveBeenCalledTimes(1);
});

const spoken = (name: string) =>
    String(
        screen.getByRole("button", { name: new RegExp(`^${name}\\.`) }).props.accessibilityLabel
    );

test("a chat is read, muted or pinned from its row, which offers the way back", async () => {
    marked.pins = ["b"];
    const chats = setup(() => [chat("a", 5, { unreadCount: 2 }), chat("b", 6)]);
    const pin = jest.spyOn(chats, "pin").mockResolvedValue("done");
    const mute = jest.spyOn(chats, "mute").mockResolvedValue("done");
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}\\.`) });
    const labels = (name: string) =>
        row(name).props.accessibilityActions.map(({ label }: { label: string }) => label);
    expect(labels("Chat b")).toEqual(["Preview", "Mute", "Unpin", "About this chat"]);
    expect(labels("Chat a")).toEqual(["Preview", "Read", "Mute", "Pin", "About this chat"]);
    const say = (name: string, actionName: string) =>
        fireEvent(row(name), "accessibilityAction", { nativeEvent: { actionName } });
    await say("Chat a", "read");
    expect(labels("Chat a")).toEqual(["Preview", "Mute", "Pin", "About this chat"]);
    await say("Chat a", "pin");
    expect(pin).toHaveBeenCalledWith("a", true);
    await say("Chat b", "mute");
    expect(mute).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }), "Chat b", true);
});

test("a read chat is marked unread from its row, and the mark is taken off again", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const chats = setup(() => [
        chat("a", 5, { markedUnread: false }),
        chat("none", 6, { markedUnread: false, latestMessage: null }),
    ]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    // A chat with no message is called by its name alone.
    const row = (name: string) =>
        screen.getByRole("button", { name: new RegExp(`^${name}(\\.|$)`) });
    const labels = (name: string) =>
        row(name).props.accessibilityActions.map(({ label }: { label: string }) => label);
    const say = (actionName: string) =>
        fireEvent(row("Chat a"), "accessibilityAction", { nativeEvent: { actionName } });
    const dots = () => screen.queryAllByTestId("mark-unread", { includeHiddenElements: true });
    // A chat with nothing in it has nothing to come back for.
    expect(labels("Chat none")).toEqual(["Preview", "Mute", "Pin", "About this chat"]);
    expect(labels("Chat a")).toEqual(["Preview", "Unread", "Mute", "Pin", "About this chat"]);

    await say("unread");
    expect(spoken("Chat a")).toMatch(/^Chat a\. Group chat\. Unread\. /);
    expect(dots()).toHaveLength(1);
    expect(labels("Chat a")).toEqual(["Preview", "Read", "Mute", "Pin", "About this chat"]);
    await fireEvent.press(screen.getByRole("button", { name: "Unread" }));
    expect(names()).toEqual(["Chat a"]);

    await say("read");
    expect(screen.getByText("No chats here")).toBeOnTheScreen();
    expect(alert).not.toHaveBeenCalled();

    // Without a connection it says so and nothing changes.
    await fireEvent.press(screen.getByRole("button", { name: "All" }));
    marked.offline = true;
    await say("unread");
    expect(dots()).toHaveLength(0);
    expect(alert).toHaveBeenCalledTimes(1);
});

test("read without a connection, a marked chat loses its count and keeps its mark, quietly", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const chats = setup(() => [chat("a", 5, { markedUnread: true, unreadCount: 2 })]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    marked.offline = true;
    await fireEvent(screen.getByRole("button", { name: /^Chat a\./ }), "accessibilityAction", {
        nativeEvent: { actionName: "read" },
    });
    await act(async () => {});
    expect(screen.getAllByTestId("mark-unread", { includeHiddenElements: true })).toHaveLength(1);
    expect(chats.get().chats[0]!.unreadCount).toBe(0);
    expect(alert).not.toHaveBeenCalled();
});

test("a pinned chat comes first with a pin, a muted one has its mark, and both are said", async () => {
    marked.pins = ["c"];
    marked.muted = ["b"];
    const chats = setup(() => [chat("a", 5), chat("b", 6), chat("c", 7)]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(names()).toEqual(["Chat c", "Chat a", "Chat b"]);
    expect(screen.getAllByTestId("mark-pinned", { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getAllByTestId("mark-muted", { includeHiddenElements: true })).toHaveLength(1);
    expect(spoken("Chat c")).toContain("Pinned");
    expect(spoken("Chat b")).toContain("Muted");
    expect(spoken("Chat a")).not.toMatch(/Pinned|Muted/);
});

const direct = (id: string, partner: string) =>
    chat(id, 5, { kind: 1, title: "", dmPartner: { userId: partner, userName: `Chat ${id}` } });
const dots = () => screen.queryAllByTestId("online-dot", { includeHiddenElements: true });

test("the dot is on a direct chat with somebody online, and gone without a connection", async () => {
    const chats = setup(() => [direct("a", "ben"), direct("b", "ann"), chat("c", 7)]);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(dots()).toHaveLength(0);
    jest.mocked(chatRow).mockClear();
    await act(() => {
        chats.presence.onEvent("presence.changed", { userId: "ben", status: "online" });
    });
    expect(dots()).toHaveLength(1);
    expect(spoken("Chat a")).toContain("Online");
    expect(spoken("Chat b")).not.toContain("Online");
    // The dot is placed on the picture: the view that holds both is no wider than the picture.
    const holder = screen.getByTestId("picture-with-dot", { includeHiddenElements: true });
    expect(holder).toHaveStyle({ width: 64, height: 64 });
    // Only the row it is about is drawn again.
    expect(jest.mocked(chatRow).mock.calls.map(([row]) => row.id)).toEqual(["a"]);
    await act(() => chats.onOffline());
    expect(dots()).toHaveLength(0);
});

test("with no chats at all, one button starts one", async () => {
    const chats = setup(() => []);
    await render(<ChatListScreen />);
    await act(() => chats.refresh());
    expect(screen.getByText("Write to one person, or start a group.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Start a chat" }));
    expect(mockPush).toHaveBeenCalledWith("/new-chat");
});
