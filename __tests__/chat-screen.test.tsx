import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { ActionSheetIOS, Alert, AppState, FlatList, Linking, View } from "react-native";

import { ChatScreen } from "@/features/chat/chat-screen";
import { useRead } from "@/features/chat/use-room";
import { type DataState, useDataState } from "@/features/data/data";
import { createStore, migrate } from "@/features/offline/store";
import type { Api } from "@shared/api";
import { type Chat, createChats } from "@shared/chats";
import type { Message } from "@shared/messages";
import * as notice from "@shared/notice";
import { createRoom } from "@shared/room";
import { createSync } from "@shared/sync";

import { nodeDatabase } from "./helpers/node-database";

const mockRouter = { push: jest.fn(), navigate: jest.fn() };
jest.mock("expo-router", () => ({
    Color: {},
    Stack: { Screen: () => null },
    useIsFocused: () => mockFocused,
    useRouter: () => mockRouter,
    get router() {
        return mockRouter;
    },
}));
let mockFocused = true;
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", teamId: "t", name: "Mika Lund" },
    }),
}));
// Every call is one row drawn.
jest.mock("@shared/notice", () => {
    const actual = jest.requireActual("@shared/notice");
    return { ...actual, noticeOf: jest.fn(actual.noticeOf) };
});
const drawn = jest.mocked(notice.noticeOf);

const START = new Date().setHours(12, 0, 0, 0) - 86_400_000;
const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });
const message = (n: number, over: Partial<Message> = {}): Message => {
    const sent = new Date(START + n * 1_000).toISOString();
    return {
        id: `m${String(n).padStart(5, "0")}`,
        channelId: "c1",
        seq: n,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben Okafor" },
        body: [paragraph({ type: "text", text: `Text ${n}` })],
        bodyText: `Text ${n}`,
        tsSent: sent,
        tsUpdated: sent,
        deletedAt: null,
        ...over,
    };
};
const chat: Chat = {
    id: "c1",
    kind: 1,
    dmPartner: { userId: "ben", userName: "Ben Okafor" },
    unreadCount: 0,
    latestMessage: null,
    tsCreated: new Date(START).toISOString(),
};

const running: { stop(): void }[] = [];
afterEach(() => running.splice(0).forEach((one) => one.stop()));
beforeEach(() => {
    jest.clearAllMocks();
    mockFocused = true;
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

async function setup(history: Message[], { down = false, unread = 0 } = {}) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const link: { up: boolean; answer: unknown } = { up: true, answer: null };
    const api = {
        get: async (path: string) => {
            if (down) throw new Error("down");
            if (path.endsWith("/older/")) return { messages: [], hasMore: false };
            const messages = path.endsWith("/messages/") ? history : [];
            return { server_time: new Date(START).toISOString(), data: { messages } };
        },
    } as unknown as Api;
    await store.putChats([{ ...chat, unreadCount: unread }], []);
    let ids = 0;
    const sync = createSync({
        store,
        api,
        send: async (_, payload) => {
            if (!link.up) return null;
            if (link.answer) return link.answer;
            const { body, body_text: bodyText } = payload as Record<string, unknown>;
            const mine = { sender: { userId: "me", userName: "Mika Lund" }, body, bodyText };
            return { ok: true, data: message(50_000 + ids, mine) };
        },
        userId: "me",
        newId: () => `u${++ids}`,
    });
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    running.push(sync, chats);
    const reads = { seen: jest.fn((_: Message) => true) };
    const room = (channelId: string) =>
        createRoom({
            channelId,
            store,
            api,
            catchUp: sync.catchUp,
            userId: "me",
            unread: { count: unread, upTo: null },
        });
    const data = { store, sync, chats, room, rooms: new Set(), reads };
    const state = { status: "ready", data } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    return { store, sync, chats, link, reads, data };
}

const show = async () => {
    const view = await render(<ChatScreen id="c1" />);
    await settle();
    return view;
};
const field = () => screen.getByLabelText("Message");
const type = async (text: string) => {
    await fireEvent.changeText(field(), text);
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
};

test("a message is one stop for VoiceOver, with its day, its writer and all its words", async () => {
    await setup([
        message(0, { tsSent: new Date(START - 86_400_000).toISOString(), sender: null }),
        message(1, {
            editedAt: "x",
            body: [
                paragraph(
                    { type: "mention", props: { userId: "me", userName: "Mika" } },
                    { type: "text", text: " look" }
                ),
                { type: "checkListItem", props: { checked: true }, content: "done" },
                { type: "image", props: { name: "a.png" } },
            ],
        }),
    ]);
    await show();
    expect(screen.getByText("Yesterday")).toBeOnTheScreen();
    expect(screen.getByText("Former member")).toBeOnTheScreen();
    const row = screen.getByLabelText(
        /^Ben Okafor, .+, edited\. @Mika look ☑ done Photo a\.png$/
    );
    expect(row).toBeOnTheScreen();
});

test("the last message stands above the field, also when the field's layout event was lost", async () => {
    const measure = jest.spyOn(View.prototype as never, "measure" as never);
    measure.mockImplementation(((done: (...place: number[]) => void) =>
        done(0, 0, 390, 120, 0, 0)) as never);
    await setup([message(1)]);
    await show();
    measure.mockRestore();
    const lists = screen.container.queryAll((view) => view.props.scrollIndicatorInsets);
    expect(lists[0]?.props.scrollIndicatorInsets).toEqual({ top: 128 });
    expect(lists[0]?.props.contentContainerStyle).toMatchObject({ paddingTop: 128 });
});

test("a field that grows does not hide the newest message, and moves nobody who reads further up", async () => {
    const scroll = jest.spyOn(FlatList.prototype, "scrollToOffset").mockReturnValue();
    await setup([message(1)]);
    await show();
    const [list] = screen.container.queryAll((view) => view.props.scrollIndicatorInsets);
    const [below] = screen.container.queryAll(
        (view) => view.props.onLayout && view.props.style?.position === "absolute"
    );
    const grow = (height: number) =>
        fireEvent(below!, "layout", { nativeEvent: { layout: { width: 390, height } } });
    const read = (y: number) =>
        fireEvent.scroll(list!, {
            nativeEvent: {
                contentOffset: { x: 0, y },
                contentSize: { width: 390, height: 4_000 },
                layoutMeasurement: { width: 390, height: 700 },
            },
        });
    scroll.mockClear();
    await grow(120);
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    await read(900);
    scroll.mockClear();
    await grow(160);
    expect(scroll).not.toHaveBeenCalled();
    await read(0);
    await grow(200);
    expect(scroll).toHaveBeenCalledTimes(1);
    // The list told of its own move first.
    await read(150);
    await grow(350);
    expect(scroll).toHaveBeenCalledTimes(2);
    scroll.mockRestore();
});

test("sending: the text leaves the field, shows at once, and is one message in the end", async () => {
    const { link, sync } = await setup([message(1)]);
    await show();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    link.up = false;
    await type("On my way");
    expect(field().props.value).toBe("");
    expect(screen.getAllByText("On my way")).toHaveLength(1);
    link.up = true;
    await act(() => sync.flush());
    await settle();
    expect(screen.getAllByText("On my way")).toHaveLength(1);
    expect(screen.getAllByText("Mika Lund")).toHaveLength(1);
});

test("a message that was refused can be sent again, copied or deleted", async () => {
    const { link } = await setup([message(1)]);
    const sheet = jest
        .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
        .mockImplementation(() => {});
    await show();
    link.answer = { ok: false, code: "FORBIDDEN" };
    await type("Too early");
    const pick = async (index: number) => {
        await fireEvent.press(screen.getByText("Not sent. Tap to try again"));
        const [options, chosen] = sheet.mock.calls.at(-1)!;
        expect(options.options).toEqual(["Try again", "Copy", "Delete", "Cancel"]);
        chosen(index);
        await settle();
    };
    await pick(1);
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("Too early");
    link.answer = null;
    await pick(0);
    expect(screen.queryByText("Not sent. Tap to try again")).toBeNull();
    expect(screen.getAllByText("Too early")).toHaveLength(1);
    link.answer = { ok: false, code: "FORBIDDEN" };
    await type("Never mind");
    await pick(2);
    expect(screen.queryByText("Never mind")).toBeNull();
});

test("typed text is there again when the chat is opened again, and gone once sent", async () => {
    const { chats } = await setup([message(1)]);
    const first = await show();
    await fireEvent.changeText(field(), "half a sen");
    await act(async () => first.unmount());
    expect(chats.get().drafts).toEqual({ c1: "half a sen" });
    await show();
    expect(field().props.value).toBe("half a sen");
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(chats.get().drafts).toEqual({});
});

test("only a safe address in a message can be tapped", async () => {
    const link = (text: string, href: string) => ({
        type: "link",
        href,
        content: [{ type: "text", text }],
    });
    await setup([
        message(1, {
            body: [
                paragraph(link("site", "https://example.com/a")),
                paragraph(link("bad", "javascript:alert(1)")),
                paragraph(link("task", "https://genosai.dev/workspace/tasks/task/57")),
            ],
        }),
    ]);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await show();
    await fireEvent.press(screen.getByText("bad"));
    expect(open).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("site"));
    expect(open).toHaveBeenCalledWith("https://example.com/a");
    await fireEvent.press(screen.getByText("task"));
    expect(mockRouter.push).toHaveBeenCalledWith("/task/57");
    const actions = screen.getByLabelText(/^Ben Okafor/).props.accessibilityActions;
    expect(actions).toEqual([
        { name: "open-0", label: "Open site" },
        { name: "open-1", label: "Open task" },
    ]);
});

test("a task made in the chat opens its task", async () => {
    await setup([
        message(1, { taskId: 7, displayId: "KSK-7", taskStatus: "WIP", bodyText: "Print signs" }),
    ]);
    await show();
    await fireEvent.press(screen.getByText("KSK-7, WIP"));
    expect(mockRouter.push).toHaveBeenCalledWith("/task/7");
});

test("a line written by Genos is in the reader's language and opens its task", async () => {
    await setup([
        message(1, {
            sender: null,
            metadata: { systemNotice: "task_moved_by_rule", ruleName: "Triage", movedTaskId: 9 },
        }),
    ]);
    await show();
    await fireEvent.press(screen.getByText("Rule “Triage” moved a task to another project."));
    expect(mockRouter.push).toHaveBeenCalledWith("/task/9");
});

test("empty, and not loaded: each says so, and the field stays", async () => {
    await setup([]);
    const first = await show();
    expect(screen.getByText("This is the start of your chat with Ben Okafor.")).toBeOnTheScreen();
    await act(async () => first.unmount());
    await setup([message(1)], { down: true });
    await show();
    expect(screen.getByText("Couldn’t load this chat")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
    expect(field()).toBeOnTheScreen();
});

test("a long chat: few rows at first, and one new message draws one row", async () => {
    const { store } = await setup(Array.from({ length: 3_000 }, (_, i) => message(i + 1)));
    await show();
    const first = new Set(drawn.mock.calls.map(([m]) => m.id));
    expect(first.size).toBeLessThan(60);
    drawn.mockClear();
    await act(() => store.save(message(3_001)));
    await settle();
    expect(screen.getByText("Text 3001")).toBeOnTheScreen();
    expect(drawn.mock.calls.map(([m]) => m.id)).toEqual(["m03001"]);
});

test("read is only what is in front of the person", async () => {
    const { reads, chats } = await setup([message(1)], { unread: 1 });
    const read = jest.spyOn(chats, "read");
    let see: (m: Message) => void = () => {};
    function Probe() {
        see = useRead("c1");
        return null;
    }
    // The app is in front, and the screen comes back to the front of the app.
    AppState.currentState = "active";
    mockFocused = false;
    const view = await render(<Probe />);
    await act(async () => see(message(1)));
    expect(reads.seen).not.toHaveBeenCalled();
    mockFocused = true;
    await view.rerender(<Probe />);
    expect(reads.seen).toHaveBeenCalledWith(message(1));
    expect(read).toHaveBeenCalledWith("c1", "m00001");
});

test("sent from the same chat open elsewhere: the text does not come back", async () => {
    const { chats } = await setup([message(1)]);
    await chats.saveDraft("c1", "hello");
    const view = await show();
    expect(field().props.value).toBe("hello");
    await act(() => chats.saveDraft("c1", ""));
    expect(field().props.value).toBe("");
    await act(async () => view.unmount());
    expect(chats.get().drafts).toEqual({});
});

test("a message that cannot be kept on the device goes back to the field", async () => {
    const { store } = await setup([message(1)]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    jest.spyOn(store, "addUnsent").mockRejectedValue(new Error("disk full"));
    await show();
    await type("Do not lose this");
    expect(field().props.value).toBe("Do not lose this");
    expect(alert).toHaveBeenCalledTimes(1);
});

test("written before the chat was loaded: the failure and the way out stay", async () => {
    const { link } = await setup([message(1)], { down: true });
    await show();
    link.up = false;
    await type("Hello?");
    expect(screen.getByText("Hello?")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
});

test("a file that is attached to the message is shown and read out", async () => {
    const attachments = [{ id: "a", fileUrl: "/x/plan.pdf", fileName: "Plan.pdf", mime: "x/y" }];
    await setup([message(1, { body: [], attachments })]);
    await show();
    expect(screen.getByText("Plan.pdf")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Ben Okafor, .+File Plan\.pdf$/)).toBeOnTheScreen();
});

test("links with the same words, also in a table, each open their own address", async () => {
    const here = (href: string) => [{ type: "link", href, content: "here" }];
    const rows = [{ cells: [here("https://example.com/1"), here("https://example.com/2")] }];
    await setup([
        message(1, { body: [{ type: "table", content: { type: "tableContent", rows } }] }),
    ]);
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await show();
    const row = screen.getByLabelText(/^Ben Okafor/);
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "open-1" } });
    expect(open).toHaveBeenLastCalledWith("https://example.com/2");
});
