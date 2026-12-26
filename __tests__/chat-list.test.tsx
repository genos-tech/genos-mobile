import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Alert } from "react-native";
import { type IKeyboardState, useKeyboardState } from "react-native-keyboard-controller";

import { ChatListScreen } from "@/features/chats/chat-list-screen";
import { type DataState, retryData, useDataState } from "@/features/data/data";
import { type Api, ApiError } from "@shared/api";
import type { RefWords } from "@shared/body";
import { chatRow } from "@shared/chat-row";
import { type Chat, createChats } from "@shared/chats";
import { createPresence, type Presence } from "@shared/presence";
import type { Message } from "@shared/messages";
import { createSearch } from "@shared/search";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
    useRouter: () => mockRouter,
    get router() {
        return mockRouter;
    },
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
    Stack: {
        SearchBar: jest.requireActual("./helpers/search-bar").MockSearchBar,
    },
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 62, bottom: 34, left: 0, right: 0 }),
}));
const mockRouter = { push: mockPush };
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
// Every call is one row drawn.
jest.mock("@shared/chat-row", () => {
    const actual = jest.requireActual("@shared/chat-row");
    return { ...actual, chatRow: jest.fn(actual.chatRow) };
});

/** What search asks the device and the server for. Nothing there, unless a test says so. */
const kept = {
    messages: [] as Message[],
    broken: false,
    answer: null as null | (() => Promise<unknown>),
};
beforeEach(() => Object.assign(kept, { messages: [], broken: false, answer: null }));
const search = (refs: RefWords, channelId?: string) =>
    createSearch({
        store: {
            byIds: async (ids) => kept.messages.filter((m) => ids.includes(m.id)),
            find: async () => {
                if (kept.broken) throw new Error("busy");
                return kept.messages;
            },
            oldest: async () => ({ id: null, end: true }),
            addOlder: async () => true,
        },
        api: kept.answer && ({ post: kept.answer } as unknown as Api),
        teamId: "t",
        channelId,
        refs,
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
    const state = { status: "ready", data: { chats, presence, search } } as unknown as DataState;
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
    const row = screen.getByRole("button", { name: /^Chat a\. 2 unread\. / });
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
    expect(spoken("Chat a")).toMatch(/^Chat a\. Unread\. /);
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

describe("search", () => {
    const field = () => screen.getByLabelText("Search chats");
    const type = async (text: string) => {
        await fireEvent.changeText(field(), text);
        await act(async () => void (await new Promise((done) => setTimeout(done, 550))));
    };
    const open = async () => {
        const chats = setup(() => [chat("a", 5), chat("b", 6), direct("c", "ben")]);
        await render(<ChatListScreen />);
        await act(() => chats.refresh());
        return chats;
    };
    const results = () =>
        screen.getAllByRole("button").map((row) => String(row.props.accessibilityLabel ?? ""));

    test("chats by their name and messages by their words; a result opens at the message", async () => {
        kept.messages = [
            message("a", 30, { bodyText: "Text of a" }),
            message("b", 40, { isThreadReply: true, threadRootId: "root" }),
        ];
        await open();
        await type("text");
        expect(screen.getByRole("header", { name: "Messages" })).toBeOnTheScreen();
        expect(screen.queryByRole("header", { name: "Chats" })).toBeNull();
        // The list below is covered, so only the results are read.
        // With the time, which just after midnight is the day before.
        expect(results()).toEqual([
            expect.stringMatching(/^Chat a\. Ben: Text of a\. (\d|Yesterday)/),
            expect.stringMatching(/^Chat b\. Ben: Text of b\. In a thread\. (\d|Yesterday)/),
        ]);
        await fireEvent.press(screen.getByRole("button", { name: /^Chat a/ }));
        expect(mockPush).toHaveBeenLastCalledWith("/chat/a?messageId=a-30");
        await fireEvent.press(screen.getByRole("button", { name: /^Chat b/ }));
        expect(mockPush).toHaveBeenLastCalledWith("/chat/b/thread/root?messageId=b-40");

        kept.messages = [];
        await type("chat A");
        expect(screen.getByRole("header", { name: "Chats" })).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: /^Chat a/ }));
        expect(mockPush).toHaveBeenLastCalledWith("/chat/a");
        await type("");
        expect(names()).toEqual(["Chat a", "Chat c", "Chat b"]);
    });

    test("many chats fit: a few first, and all of them on request", async () => {
        const chats = setup(() => Array.from({ length: 9 }, (_, i) => chat(`n${i}`, i)));
        await render(<ChatListScreen />);
        await act(() => chats.refresh());
        await type("chat");
        expect(names()).toHaveLength(4);
        await fireEvent.press(screen.getByRole("button", { name: "Show all 9 chats" }));
        expect(names()).toHaveLength(9);
    });

    test("nothing found says what was looked for, also in Japanese letters", async () => {
        await open();
        // The mark is there only until the device is read, a moment after typing: on a clock of
        // its own, so that a busy machine cannot miss it.
        jest.useFakeTimers();
        try {
            await fireEvent.changeText(field(), "印刷会社");
            expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
            await act(async () => void (await jest.advanceTimersByTimeAsync(550)));
            expect(screen.getByText("Nothing found for “印刷会社”")).toBeOnTheScreen();
        } finally {
            jest.useRealTimers();
        }
    });

    test("no answer from the server: it says where it looked, and can try again", async () => {
        let up = false;
        kept.messages = [message("a", 30)];
        kept.answer = async () => {
            if (!up) throw new ApiError("server", 503);
            return { results: [{ chat_id: "x", message_id: "m", title: "Old", snippet: "text" }] };
        };
        await open();
        await type("text");
        expect(
            screen.getByText("Genos didn’t answer. Only this iPhone was searched.")
        ).toBeOnTheScreen();
        expect(results().some((label) => label.startsWith("Chat a"))).toBe(true);
        up = true;
        await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
        await act(async () => void (await new Promise((done) => setTimeout(done, 550))));
        expect(screen.queryByText(/Only this iPhone/)).toBeNull();
        expect(results().at(-1)).toMatch(/^Old\. text/);
    });

    test("what is found begins right below the field and ends above the keyboard", async () => {
        const state = { height: 336, isVisible: true } as IKeyboardState;
        const keyboard = jest.mocked(useKeyboardState);
        const closed = keyboard.getMockImplementation();
        await open();
        await type("chat");
        const list = () => screen.getByTestId("search-results").props;
        // The bar at the top and its field, with no room for the large title.
        expect(list().contentContainerStyle).toEqual({ paddingTop: 62 + 54 });
        expect(list().contentInset).toEqual({ bottom: 34 });
        keyboard.mockImplementation((select) => select!(state));
        await type("chats");
        keyboard.mockImplementation(closed);
        expect(list().contentInset).toEqual({ bottom: 336 });
        expect(list().scrollIndicatorInsets).toEqual({ top: 62 + 54, bottom: 336 });
        // Two that move the list would not agree about the first results.
        expect(list().contentInsetAdjustmentBehavior).toBe("never");
        expect(list().automaticallyAdjustKeyboardInsets).toBeFalsy();
    });

    test("a search that is not complete says so, and can be tried again", async () => {
        const speak = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
        kept.answer = async () => ({ results: [], degraded: true });
        await open();
        await type("text");
        expect(
            screen.getByText("Genos couldn’t search everything. Some messages may be missing.")
        ).toBeOnTheScreen();
        expect(speak).toHaveBeenLastCalledWith("Nothing found for “text”", { queue: true });

        kept.broken = true;
        await type("words");
        expect(screen.getByText("This iPhone couldn’t be searched.")).toBeOnTheScreen();
        expect(screen.queryByText(/Nothing found/)).toBeNull();
        expect(speak).toHaveBeenLastCalledWith("This iPhone couldn’t be searched.", {
            queue: true,
        });
        Object.assign(kept, { broken: false, messages: [message("a", 30)] });
        await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
        await act(async () => void (await new Promise((done) => setTimeout(done, 550))));
        expect(screen.queryByText("This iPhone couldn’t be searched.")).toBeNull();
        speak.mockRestore();
    });

    test("offline it says so, and asks again when there is a connection", async () => {
        const asked = jest.fn(async () => {
            throw new ApiError("offline");
        });
        kept.answer = asked;
        const chats = await open();
        await act(async () => {
            chats.onDropped();
            chats.onOffline();
        });
        await type("text");
        expect(screen.getByText("Offline. Only this iPhone was searched.")).toBeOnTheScreen();
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
        expect(asked).toHaveBeenCalledTimes(1);
        await act(async () => void (await chats.onConnected()));
        await act(async () => void (await new Promise((done) => setTimeout(done, 550))));
        expect(asked).toHaveBeenCalledTimes(2);
    });
});
