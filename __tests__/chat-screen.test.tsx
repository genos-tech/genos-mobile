import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    ActionSheetIOS,
    Alert,
    AppState,
    Dimensions,
    FlatList,
    Keyboard,
    Linking,
    ScrollView,
    StyleSheet,
    View,
} from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";

import { ChatScreen } from "@/features/chat/chat-screen";
import { ThreadScreen } from "@/features/chat/thread-screen";
import { useRead } from "@/features/chat/use-room";
import { type DataState, useDataState } from "@/features/data/data";
import { answerEmoji } from "@/features/emoji/pick";
import { answerGif } from "@/features/gif/pick";
import { createStore, migrate } from "@/features/offline/store";
import { haptics } from "@/platform/haptics";
import { outgoingFiles } from "@/platform/outgoing-folder";
import * as picker from "@/platform/pick";
import { motion } from "@/theme/motion";
import { createActions } from "@shared/actions";
import { createEmoji } from "@shared/emoji-store";
import { type Api, ApiError } from "@shared/api";
import { createAppDrafts } from "@shared/app-drafts";
import type { RefWords } from "@shared/body";
import { createCapture } from "@shared/capture";
import { createChatAsks } from "@shared/chat-asks";
import { createFlags } from "@shared/flags";
import { createChatProfiles } from "@shared/chat-profile";
import { type Chat, createChats } from "@shared/chats";
import type { Message } from "@shared/messages";
import * as notice from "@shared/notice";
import { createOutgoing } from "@shared/outgoing";
import { createRoom } from "@shared/room";
import { createSafety } from "@shared/safety";
import { createSearch } from "@shared/search";
import { createThread } from "@shared/thread";
import { createThreadLinks } from "@shared/thread-links";
import { createSync } from "@shared/sync";

import { chooseFrom, menuChoices } from "./helpers/menu";
import { nodeDatabase } from "./helpers/node-database";
import { safetyOf } from "./helpers/safety";
import { enriched } from "../__mocks__/react-native-enriched-html";
import { RICH } from "../shared/rich";

const mockRouter = { push: jest.fn(), navigate: jest.fn() };
jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
    Stack: {
        Screen: (props: { options?: object }) => {
            // As in the navigation: what a screen sets is laid over what it set before.
            mockHeader = { ...mockHeader, ...props.options };
            return null;
        },
        SearchBar: jest.requireActual("./helpers/search-bar").MockSearchBar,
    },
    useIsFocused: () => mockFocused,
    useRouter: () => mockRouter,
    get router() {
        return mockRouter;
    },
}));
let mockFocused = true;
let mockHeader: { title?: string; headerTitle?: () => React.ReactElement } = {};
// The pickers and the rewriting of pictures are the system's.
jest.mock("@/platform/pick", () => ({
    pickPhotos: jest.fn(),
    pickFiles: jest.fn(),
    takePhoto: jest.fn(),
    prepare: jest.fn(async (original: object) => original),
    discard: jest.fn(),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({
    useDataState: jest.fn(),
    retryData: jest.fn(),
    openData: () => null,
    whenStarted: async () => {},
}));
jest.mock("@/features/session/session", () => ({
    session: { state: { status: "signed-out" } },
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", teamId: "t", name: "Mika Lund" },
    }),
}));
// The system tells when a sheet is up and when it is gone; its stand-in for tests does not.
jest.mock("react-native/Libraries/Modal/Modal", () => {
    const { useEffect, useRef } = jest.requireActual("react");
    function MockModal(props: {
        visible: boolean;
        onShow?: () => void;
        onDismiss?: () => void;
        children: unknown;
    }) {
        const { visible, onShow, onDismiss, children } = props;
        const before = useRef(false);
        useEffect(() => {
            if (!before.current && visible) mockSheet.up = () => onShow?.();
            if (!before.current && visible && !mockSheet.slow) onShow?.();
            if (before.current && !visible) onDismiss?.();
            before.current = visible;
        }, [visible, onShow, onDismiss]);
        return visible ? children : null;
    }
    return { __esModule: true, default: MockModal };
});
/** A slow sheet is only up once the test calls `up`. */
const mockSheet = { slow: false, up: () => {} };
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
    mockHeader = {};
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

async function setup(
    history: Message[],
    {
        down = false,
        unread = 0,
        replies = [] as Message[],
        older = [] as Message[],
        lost = false,
        kind = chat.kind,
        /** What the server says for a path: drafts of AI apps, and what belongs to a thread. */
        answers = {} as Record<string, unknown>,
    } = {}
) {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const writes = {
        put: jest.fn(async (_path: string, _body: unknown): Promise<unknown> => ({})),
        post: jest.fn(async (_path: string, _body: unknown): Promise<unknown> => ({})),
        delete: jest.fn(async (_path: string): Promise<unknown> => ({})),
    };
    const link: { up: boolean; answer: unknown; olderDown?: boolean; lost?: boolean } = {
        up: true,
        answer: null,
        lost,
    };
    const api = {
        get: async (path: string, query: Record<string, string> = {}) => {
            if (down) throw new Error("down");
            if (path in answers) return answers[path];
            if (path.startsWith("/api/v2/")) throw new ApiError("offline");
            if (path.endsWith("/around/")) {
                if (link.lost) throw new Error("down");
                const main = history.filter((m) => !m.isThreadReply);
                const at = main.findIndex((m) => m.id === query.message_id);
                if (at < 0) throw new ApiError("not-found", 404, true);
                const from = Math.max(0, at - Number(query.before));
                const to = at + 1 + Number(query.after);
                const messages = main.slice(from, to);
                const hasNewer = to < main.length;
                return { messageId: main[at]!.id, messages, hasOlder: from > 0, hasNewer };
            }
            if (path.endsWith("/older/")) {
                if (link.olderDown) throw new Error("down");
                return { messages: older, hasMore: false };
            }
            if (path.startsWith("/api/v3/messages/")) {
                if (link.lost) throw new Error("down");
                const one = [...history, ...replies].find((m) => path.endsWith(`/${m.id}/`));
                if (!one) throw new ApiError("not-found", 404, true);
                return one;
            }
            const messages = path.endsWith("/messages/") ? history : replies;
            return { server_time: new Date(START).toISOString(), data: { messages } };
        },
        ...writes,
    } as unknown as Api;
    await store.putChats([{ ...chat, kind, unreadCount: unread }], []);
    let ids = 0;
    const sent: unknown[] = [];
    const uploads: { name: string; end: (status: number, body: object) => void }[] = [];
    const outgoing = createOutgoing({
        base: "https://api.example.test",
        token: async () => "t",
        upload: ({ name, onProgress }) => {
            onProgress(0.42);
            let end = (_: { status: number; problem: string; body: string }) => {};
            const answer = new Promise<Parameters<typeof end>[0]>((done) => (end = done));
            uploads.push({
                name,
                end: (status, body) => end({ status, problem: "", body: JSON.stringify(body) }),
            });
            return { answer, cancel: () => end({ status: 0, problem: "cancelled", body: "" }) };
        },
        folder: outgoingFiles(null),
        store,
        newId: () => randomUUID(),
        limitMb: async () => 1,
    });
    await outgoing.open();
    store.onChange(() => void outgoing.tidy());
    const sync = createSync({
        store,
        api,
        send: async (_, payload) => {
            if (!link.up) return null;
            if (link.answer) return link.answer;
            const { body, body_text: bodyText, parent_id: root } = payload as Partial<Message>;
            sent.push(payload);
            const mine = { sender: { userId: "me", userName: "Mika Lund" }, body, bodyText };
            const under = root ? { isThreadReply: true, threadRootId: root } : {};
            return { ok: true, data: message(50_000 + ids, { ...mine, ...under }) };
        },
        userId: "me",
        newId: () => `u${++ids}`,
        upload: (file, channelId) => outgoing.upload(file, channelId),
    });
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    running.push(sync, chats);
    const reads = { seen: jest.fn((_: Message) => true) };
    const room = (channelId: string, at?: string) =>
        createRoom({
            channelId,
            at,
            store,
            api,
            catchUp: sync.catchUp,
            userId: "me",
            unread: { count: unread, upTo: null },
        });
    const thread = (channelId: string, rootId: string) =>
        createThread({ channelId, rootId, store, api, catchUp: sync.catchUp });
    const search = (refs: RefWords, channelId?: string) =>
        createSearch({ store, api, teamId: "t", channelId, refs });
    const did = jest.fn(async (_name: string, _payload: unknown): Promise<unknown> => {
        return link.up ? { ok: true } : null;
    });
    const me = { userId: "me", userName: "Mika Lund" };
    const actions = createActions({ store, send: did, me, refresh: async () => true });
    const flags = createFlags({
        store,
        api: null,
        send: did,
        connected: () => link.up,
        chats,
    });
    const capture = createCapture({
        store,
        server: null,
        me: { userId: "me", name: "Mika Lund" },
        newId: () => "capture",
        today: () => "2026-12-24",
    });
    running.push(flags, capture);
    const appDrafts = createAppDrafts({ store, api, isHere: () => true });
    if (Object.keys(answers).length) await appDrafts.onConnected();
    running.push(appDrafts);
    const threadLinks = createThreadLinks({ api, teamId: "t", userId: "me" });
    const emoji = createEmoji({ store, server: null });
    await emoji.open();
    const people = async () => [
        { userId: "ben", name: "Ben Okafor" },
        { userId: "misaki", name: "佐藤 美咲" },
    ];
    const rooms = new Set();
    // What can be named besides the people of the chat.
    const naming = {
        team: async () => [
            { userId: "ben", name: "Ben Okafor" },
            { userId: "out", name: "Noor Haddad" },
        ],
        groups: async () => [{ id: "7", name: "design", members: 3 }],
        tasks: {
            refresh: async () => {},
            get: () => ({ value: [{ id: 4, name: "Kiosk" }] }),
            search: async () => ({
                rows: [
                    {
                        id: "215",
                        projectId: 4,
                        displayId: "KSK-214",
                        title: "Ticket button",
                        isMilestone: false,
                    },
                ],
                more: false,
            }),
        },
        notes: { refresh: async () => {}, get: () => ({ value: { notes: [] } }) },
    };
    const data = {
        ...{ store, sync, chats, room, thread, search, rooms, reads, actions, people, outgoing },
        ...{ flags, capture, emoji, appDrafts, threadLinks },
        chatAsks: createChatAsks({ api: null }),
        ...naming,
        userId: "me",
    };
    const state = { status: "ready", data } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    return {
        ...{ store, sync, chats, link, reads, data, did, sent, uploads, outgoing, flags },
        ...{ capture, emoji, appDrafts, writes },
    };
}

const show = async () => {
    const view = await render(<ChatScreen id="c1" />);
    await settle();
    return view;
};
/** Views and lists can be measured. No layout event tells their height. */
const measures = (height: { view: number; list: number }) =>
    jest.spyOn(View.prototype as never, "measure" as never).mockImplementation(function (
        this: unknown,
        done: (...place: number[]) => void
    ) {
        done(0, 0, 390, this instanceof ScrollView ? height.list : height.view, 0, 0);
    } as never);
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
    // The server names no author for what Genos itself writes.
    expect(screen.getByText("Genos")).toBeOnTheScreen();
    const row = screen.getByLabelText(
        /^Ben Okafor, .+, edited\. @Mika look ☑ done Photo a\.png$/
    );
    expect(row).toBeOnTheScreen();
});

test("the last message stands above the field, also when the field's layout event was lost", async () => {
    const measure = measures({ view: 120, list: 700 });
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
    await show();
    link.answer = { ok: false, code: "FORBIDDEN" };
    await type("Too early");
    const words = "Not sent. Tap to try again";
    const pick = async (title: string) => {
        expect(menuChoices(words)).toEqual(["Try again", "Copy", "Delete"]);
        await chooseFrom(words, title);
        await settle();
    };
    await pick("Copy");
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("Too early");
    link.answer = null;
    await pick("Try again");
    expect(screen.queryByLabelText(words)).toBeNull();
    expect(screen.getAllByText("Too early")).toHaveLength(1);
    link.answer = { ok: false, code: "FORBIDDEN" };
    await type("Never mind");
    await pick("Delete");
    expect(screen.queryByText("Never mind")).toBeNull();
});

test("the field tells VoiceOver what is written in it", async () => {
    await setup([message(1)]);
    await show();
    expect(field().props.accessibilityValue).toEqual({ text: "" });
    await fireEvent.changeText(field(), "half a\u200B sen\uFFFC");
    expect(field().props.accessibilityValue).toEqual({ text: "half a sen" });
});

test("at a large text size the words of the field keep off its edge", async () => {
    await setup([message(1)]);
    const end = () => StyleSheet.flatten(field().props.style).paddingEnd;
    const screens = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
    const sized = (fontScale: number) =>
        Dimensions.set({ ...screens, window: { ...screens.window, fontScale } });
    try {
        sized(3);
        const view = await show();
        expect(end()).toBe(16);
        await view.unmount();
        sized(1);
        await show();
        expect(end()).toBeUndefined();
    } finally {
        await act(() => Dimensions.set(screens));
    }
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

test("the first words of an empty field are kept without the pause", async () => {
    const { chats } = await setup([message(1)]);
    await show();
    await fireEvent.changeText(field(), "w");
    // A message the content filter gives back must find the field taken.
    expect(chats.get().drafts).toEqual({ c1: "w" });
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
        { name: "activate" },
        { name: "open-0", label: "Open site" },
        { name: "open-1", label: "Open task" },
        { name: "open-2", label: "Profile" },
        { name: "open-3", label: "Reply" },
        { name: "open-4", label: "Message actions" },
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
    expect(reads.seen).toHaveBeenCalledWith(message(1), undefined);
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

const own = { sender: { userId: "me", userName: "Mika Lund" } };
const openMenu = async (text: string) => {
    await fireEvent(screen.getByText(text), "longPress");
    await settle();
};
const choice = (name: string) => screen.queryByRole("menuitem", { name });
/** The message goes back to its row first. */
const menuGone = () => act(async () => void (await new Promise((done) => setTimeout(done, 200))));
const names = () =>
    screen.getAllByRole("menuitem").map((one) => one.props.accessibilityLabel as string);
/** The row that opens more choices; what is set already is said after its name. */
const openGroup = (name: "Keep for later…" | "More…") =>
    fireEvent.press(screen.getByRole("menuitem", { name: new RegExp(`^${name}`) }));
const KEPT = /^(Flag for later|Remove flag|Mark done|Remind|Add to To-Do|Create task)/;
/** Chooses one, also one that stands behind a group. */
const pick = async (name: string) => {
    if (!choice(name)) {
        if (KEPT.test(name)) await openGroup("Keep for later…");
        else await openGroup("More…");
    }
    await fireEvent.press(choice(name)!);
    await menuGone();
};

test("the menu of a message has what this person can do with it", async () => {
    await setup([
        message(1),
        message(2, own),
        message(3, { ...own, replyCount: 2 }),
        message(4, { ...own, taskId: 7, displayId: "KSK-7", bodyText: "Print signs" }),
    ]);
    await show();
    const offered = async (text: string) => {
        await openMenu(text);
        const first = names();
        await openGroup("Keep for later…");
        const kept = names().slice(1);
        await fireEvent.press(screen.getByRole("button", { name: "Close" }));
        await menuGone();
        expect(screen.queryAllByRole("menuitem")).toEqual([]);
        return { first, kept };
    };
    // Without pins, the link is the only rare thing, and stands in the menu itself.
    const end = ["Ask Genos", "Keep for later…", "Copy link"];
    const kept = ["Flag for later", "Remind me…", "Add to To-Do", "Create task"];
    expect(await offered("Text 1")).toEqual({ first: ["Reply", "Copy", ...end], kept });
    expect(await offered("Text 2")).toEqual({
        first: ["Reply", "Copy", "Edit", ...end, "Delete"],
        kept,
    });
    // Others have answered it.
    expect(await offered("Text 3")).toEqual({
        first: ["Reply", "Copy", "Edit", ...end],
        kept,
    });
    // It is a task already.
    expect(await offered("Print signs")).toEqual({
        first: ["Copy", ...end],
        kept: kept.slice(0, 3),
    });
});

test("pin and the link are behind “More…”, and back leads to the first menu", async () => {
    const { data } = await setup([message(1)]);
    pinnedIn(data);
    await show();
    await openMenu("Text 1");
    const first = names();
    expect(first).toEqual(["Reply", "Copy", "Ask Genos", "Keep for later…", "More…"]);
    await openGroup("More…");
    expect(names()).toEqual(["Back, More…", "Copy link", "Pin for everyone"]);
    await fireEvent.press(choice("Back, More…")!);
    expect(names()).toEqual(first);
    await openGroup("More…");
    await pick("Copy link");
    expect(screen.getByText("Link copied")).toBeOnTheScreen();
    // The next time it opens at the first menu again.
    await openMenu("Text 1");
    expect(names()).toEqual(first);
});

const CHAT_LINK = "https://genosai.dev/workspace/chat/dm/c1";

test("a message's link is copied, and the chat says so", async () => {
    await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    await pick("Copy link");
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(`${CHAT_LINK}/message/m00001`);
    expect(screen.getByText("Link copied")).toBeOnTheScreen();
});

test("in a thread the link leads into the thread", async () => {
    await setup([message(1, { replyCount: 1 })], { replies: [reply(2)] });
    await showThread();
    await openMenu("Text 2");
    await pick("Copy link");
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(
        `${CHAT_LINK}/thread/m00001/message/m00002`
    );
    expect(screen.getByText("Link copied")).toBeOnTheScreen();
    await openMenu("Text 1");
    await pick("Copy link");
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith(`${CHAT_LINK}/thread/m00001`);
});

test("a flag shows on the message at once, and is taken off or marked done there", async () => {
    const { did } = await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    await pick("Flag for later");
    expect(did).toHaveBeenLastCalledWith("flag.add", { message_id: "m00001" });
    expect(screen.getByTestId("mark-flagged")).toBeOnTheScreen();
    expect(screen.getByLabelText(/Text 1\. Flagged$/)).toBeOnTheScreen();
    await openMenu("Text 1");
    // Seen before the group is opened.
    await fireEvent.press(screen.getByRole("menuitem", { name: "Keep for later…, Flagged" }));
    expect(choice("Flag for later")).toBeNull();
    await pick("Remove flag");
    expect(did).toHaveBeenLastCalledWith("flag.remove", { message_id: "m00001" });
    expect(screen.queryByTestId("mark-flagged")).toBeNull();
    await openMenu("Text 1");
    await pick("Flag for later");
    await openMenu("Text 1");
    await pick("Mark done");
    expect(did).toHaveBeenLastCalledWith("flag.complete", { message_id: "m00001" });
    expect(screen.queryByTestId("mark-flagged")).toBeNull();
});

test("a flag offline: the person is told, and nothing changes", async () => {
    const { did, link } = await setup([message(1)]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show();
    link.up = false;
    await openMenu("Text 1");
    await pick("Flag for later");
    expect(alert).toHaveBeenCalledWith("No connection", expect.any(String));
    expect(did).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mark-flagged")).toBeNull();
});

test("a reminder that is set shows on the message and in its menu", async () => {
    const { flags, store } = await setup([message(1)]);
    const at = new Date(Date.now() + 86_400_000).setHours(9, 0, 0, 0);
    const flag = { id: "f1", messageId: "m00001", tsCreated: new Date().toISOString() };
    const reminder = { messageId: "m00001", remindAt: new Date(at).toISOString() };
    await store.setMark("flags.open", JSON.stringify([flag]));
    await store.setMark("flags.reminders", JSON.stringify([reminder]));
    await flags.open();
    await show();
    expect(screen.getByLabelText(/Flagged\. Reminder: Tomorrow \d+:00/)).toBeOnTheScreen();
    await openMenu("Text 1");
    expect(
        screen.getByRole("menuitem", { name: /^Keep for later…, Flagged, Reminder: Tomorrow/ })
    ).toBeOnTheScreen();
    await openGroup("Keep for later…");
    await pick(screen.getByRole("menuitem", { name: /^Reminder: / }).props.accessibilityLabel);
    expect(mockRouter.push).toHaveBeenLastCalledWith("/remind?messageId=m00001");
});

test("a message opens in quick capture with its words and the way back to it", async () => {
    const { capture } = await setup([message(1), message(2, { body: [], bodyText: "" })]);
    await show();
    await openMenu("Text 1");
    await pick("Add to To-Do");
    expect(mockRouter.push).toHaveBeenLastCalledWith("/capture");
    expect(capture.get().draft).toMatchObject({
        kind: "todo",
        text: "Text 1",
        source: {
            from: "From a chat",
            href: "https://genosai.dev/workspace/chat/dm/c1/message/m00001",
        },
    });
    await openMenu("Text 1");
    await pick("Create task");
    expect(capture.get().draft).toMatchObject({ kind: "task", text: "Text 1" });
});

test("a tap opens the thread, and a reply sent to the chat opens the one it is in", async () => {
    const both = { isThreadReply: true, alsoInChannel: true, threadRootId: "m00009" };
    await setup([message(1), message(2, both)]);
    await show();
    await fireEvent.press(screen.getByText("Text 1"));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/chat/c1/thread/m00001");
    await fireEvent.press(screen.getByText("Text 2"));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/chat/c1/thread/m00009");
    await openMenu("Text 1");
    await pick("Reply");
    expect(mockRouter.push).toHaveBeenLastCalledWith("/chat/c1/thread/m00001");
});

test("reactions: from the menu and on the message, and a failed one is taken back", async () => {
    const { did, link } = await setup([message(1)]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show();
    await openMenu("Text 1");
    await fireEvent.press(screen.getByRole("button", { name: "React with 🎉" }));
    await menuGone();
    expect(did).toHaveBeenLastCalledWith("reaction.add", expect.objectContaining({ emoji: "🎉" }));
    const chip = () => screen.queryByRole("button", { name: "🎉 1" });
    expect(chip()).toBeSelected();
    expect(screen.getByLabelText(/Text 1\. 🎉 Mika Lund$/)).toBeOnTheScreen();
    link.up = false;
    await fireEvent.press(chip()!);
    await settle();
    expect(chip()).toBeSelected();
    expect(alert).toHaveBeenCalledWith("No connection", expect.any(String));
    link.up = true;
    await fireEvent.press(chip()!);
    await settle();
    expect(chip()).toBeNull();
});

test("editing: the text is in the field, and what was being written comes back", async () => {
    const { did, link } = await setup([message(1, own), message(2, own)]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show();
    await fireEvent.changeText(field(), "half a sen");
    await openMenu("Text 1");
    await pick("Edit");
    const editor = screen.getByLabelText("Edit message");
    expect(editor.props.value).toBe("Text 1");
    await fireEvent.changeText(editor, "Text one");
    link.up = false;
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await settle();
    expect(alert).toHaveBeenCalledWith("Not saved", expect.any(String));
    expect(screen.getByLabelText("Edit message").props.value).toBe("Text one");
    link.up = true;
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await menuGone();
    expect(did).toHaveBeenLastCalledWith("message.edit", {
        message_id: "m00001",
        body: [expect.objectContaining({ type: "paragraph" })],
        body_text: "Text one",
    });
    expect(field().props.value).toBe("half a sen");
});

test("a message the field cannot hold is not edited here", async () => {
    const nested = {
        type: "bulletListItem",
        content: "Milk",
        children: [{ type: "bulletListItem", content: "Oat" }],
    };
    await setup([message(1, { ...own, body: [nested] })]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show();
    await openMenu("Milk");
    await pick("Edit");
    expect(alert).toHaveBeenCalledWith("Edit this message on the web", expect.any(String));
    expect(field()).toBeOnTheScreen();
});

test("deleting asks first, and the message leaves", async () => {
    const { did } = await setup([message(1), message(2, own)]);
    const sheet = jest
        .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
        .mockImplementation(() => {});
    await show();
    await openMenu("Text 2");
    await pick("Delete");
    expect(did).not.toHaveBeenCalled();
    const [options, chosen] = sheet.mock.calls.at(-1)!;
    expect(options.title).toBe("Delete this message for everyone?");
    chosen(0);
    await settle();
    expect(screen.queryByText("Text 2")).toBeNull();
    expect(screen.getByText("Text 1")).toBeOnTheScreen();
});

test("naming someone: offered after @, and sent as the web does", async () => {
    const { sent } = await setup([message(1)]);
    await show();
    await fireEvent.changeText(field(), "Hi @be");
    await settle();
    expect(screen.queryByRole("button", { name: "Mention 佐藤 美咲" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Mention Ben Okafor" }));
    expect(field().props.value).toBe("Hi @Ben Okafor ");
    expect(screen.queryByRole("button", { name: /^Mention/ })).toBeNull();
    await type("Hi @Ben Okafor see you");
    expect(sent.at(-1)).toMatchObject({
        body: [
            {
                content: [
                    { text: "Hi " },
                    { type: "mention", props: { userId: "ben", userName: "Ben Okafor" } },
                    { text: " see you" },
                ],
            },
        ],
    });
});

test("after @: groups, and the rest of the team once something is typed", async () => {
    const { sent } = await setup([message(1)]);
    await show();
    await fireEvent.changeText(field(), "@");
    await settle();
    expect(screen.getByRole("button", { name: "Mention design" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Mention Noor Haddad" })).toBeNull();
    await fireEvent.changeText(field(), "@no");
    await settle();
    expect(screen.getByText("Not in this chat")).toBeOnTheScreen();
    await fireEvent.changeText(field(), "Hi @des");
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Mention design" }));
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent.at(-1)).toMatchObject({
        body: [
            {
                content: [
                    { text: "Hi " },
                    {
                        type: "mentionGroup",
                        props: { groupId: "7", groupName: "design", memberCount: "3" },
                    },
                    { text: " " },
                ],
            },
        ],
    });
});

test("after #: a task from the server, and it is sent as the web's reference", async () => {
    const { sent } = await setup([message(1)]);
    await show();
    await fireEvent.changeText(field(), "See #tick");
    await act(async () => void (await new Promise((done) => setTimeout(done, 300))));
    await settle();
    expect(screen.getByText("Task · KSK-214")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Link Ticket button" }));
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent.at(-1)).toMatchObject({
        body: [
            {
                content: [
                    { text: "See " },
                    {
                        type: "hashTask",
                        props: {
                            projectId: "4",
                            taskId: "215",
                            displayId: "KSK-214",
                            title: "Ticket button",
                        },
                    },
                    { text: " " },
                ],
            },
        ],
    });
});

const reply = (n: number, over: Partial<Message> = {}) =>
    message(n, { isThreadReply: true, parentId: "m00001", threadRootId: "m00001", ...over });
const showThread = async () => {
    const view = await render(<ThreadScreen chatId="c1" rootId="m00001" />);
    await settle();
    return view;
};

describe("a draft of an AI app", () => {
    const said = (value: string) => paragraph({ type: "text", text: value, styles: {} });
    const from = (app: string, over: object = {}) => ({
        "/api/v2/runtime-config/": { chat_drafts: true },
        "/api/v3/chat/drafts/": {
            drafts: [
                {
                    id: "d1",
                    channel_id: "c1",
                    thread_root_id: null,
                    body: [said("Thursday works."), said("I bring the prints.")],
                    app,
                    updated_at: new Date(START).toISOString(),
                    expires_at: null,
                    ...over,
                },
            ],
        },
    });
    const press = async (name: string) => {
        await fireEvent.press(screen.getByRole("button", { name }));
        await settle();
    };
    /** Nobody has read the words in the first moment. */
    const later = () => act(async () => void (await new Promise((done) => setTimeout(done, 650))));

    test("is read over the field, put in it with a tap, and sent only with Send", async () => {
        const answers = from("claude");
        const { sent, did } = await setup([message(1)], { answers });
        await show();
        expect(screen.getByLabelText(/^Draft from Claude, /)).toBeOnTheScreen();
        expect(screen.getByText("Thursday works.\nI bring the prints.")).toBeOnTheScreen();
        // The card itself has nothing that sends.
        expect(screen.queryByRole("button", { name: "Send" })).toBeDisabled();
        await press("Put in box");
        expect(field().props.value).toBe("Thursday works.\nI bring the prints.");
        expect(screen.queryByTestId("app-draft")).toBeNull();
        expect(screen.getByTestId("app-draft-source")).toBeOnTheScreen();
        // The second tap of a double one does not send what nobody has read.
        await press("Send");
        expect(sent).toEqual([]);
        expect(did).not.toHaveBeenCalled();
        await later();
        // The server erases it with the message.
        answers["/api/v3/chat/drafts/"].drafts = [];
        await press("Send");
        expect(sent).toEqual([
            expect.objectContaining({
                body: [said("Thursday works."), said("I bring the prints.")].map((one) =>
                    expect.objectContaining({ type: one.type })
                ),
                metadata: { draftId: "d1" },
            }),
        ]);
        expect(field().props.value).toBe("");
        expect(screen.queryByTestId("app-draft-source")).toBeNull();
        expect(screen.queryByTestId("app-draft")).toBeNull();
    });

    test("goes under what was typed, which is never replaced", async () => {
        await setup([message(1)], { answers: from("chatgpt") });
        await show();
        await fireEvent.changeText(field(), "Hi Ben,");
        expect(screen.queryByRole("button", { name: "Put in box" })).toBeNull();
        await press("Add below");
        expect(field().props.value).toBe("Hi Ben,\nThursday works.\nI bring the prints.");
    });

    test("is offered again when the field is emptied", async () => {
        const { sent } = await setup([message(1)], { answers: from("claude") });
        await show();
        await press("Put in box");
        await fireEvent.changeText(field(), "");
        await settle();
        expect(screen.getByTestId("app-draft")).toBeOnTheScreen();
        // What is written then is the person's own.
        await fireEvent.changeText(field(), "My own words");
        await later();
        await press("Send");
        expect(sent).toEqual([expect.not.objectContaining({ metadata: expect.anything() })]);
        expect(screen.getByTestId("app-draft")).toBeOnTheScreen();
    });

    test("can be discarded, and that can be taken back", async () => {
        const { writes } = await setup([message(1)], { answers: from("claude") });
        await show();
        await press("Discard");
        expect(screen.getByText("Draft discarded")).toBeOnTheScreen();
        expect(screen.queryByText(/Thursday works/)).toBeNull();
        await press("Undo");
        expect(screen.getByText(/Thursday works/)).toBeOnTheScreen();
        expect(writes.delete).not.toHaveBeenCalled();
    });

    test("with a table says before that only its words come into the field", async () => {
        const cell = (value: string) => [{ type: "text", text: value, styles: {} }];
        const table = {
            type: "table",
            content: { type: "tableContent", rows: [{ cells: [cell("A2"), cell("48")] }] },
        };
        await setup([message(1)], { answers: from("someone", { body: [table] }) });
        await show();
        expect(screen.getByLabelText(/^Draft from AI, /)).toBeOnTheScreen();
        await press("Put in as plain text");
        expect(field().props.value).toBe("A2 | 48");
    });

    test("for a thread waits there, not in the chat", async () => {
        const { sent } = await setup([message(1, { replyCount: 1 })], {
            replies: [reply(2)],
            answers: from("claude", { thread_root_id: "m00001" }),
        });
        const view = await show();
        expect(screen.queryByTestId("app-draft")).toBeNull();
        await view.unmount();
        await showThread();
        await press("Put in box");
        await later();
        await press("Send");
        expect(sent).toEqual([
            expect.objectContaining({ parent_id: "m00001", metadata: { draftId: "d1" } }),
        ]);
    });

    test("is not over a message that is being edited", async () => {
        await setup([message(1, { sender: { userId: "me", userName: "Mika Lund" } })], {
            answers: from("claude"),
        });
        await show();
        await fireEvent(screen.getByText("Text 1"), "longPress");
        await settle();
        await pick("Edit");
        expect(screen.queryByTestId("app-draft")).toBeNull();
    });
});

describe("what belongs to a thread", () => {
    const TASK = "/api/v2/task/getTaskByThreadId/";
    const NOTE = "/api/v2/note/chat/";
    const PREFERENCES = "/api/v2/user/notification-preferences/";
    const other = { target_type: "thread", target_id: "m9", chat_type: 1, label: "x" };
    const nothing = { [TASK]: {}, [NOTE]: [], [PREFERENCES]: { muted_targets: [other] } };
    const offers = () => menuChoices("Reply options");
    const choose = async (name: string) => {
        await chooseFrom("Reply options", name);
        await settle();
    };
    const open = async (
        answers: Record<string, unknown>,
        over: Partial<Message> = {},
        kind = 1
    ) => {
        const made = await setup([message(1, { replyCount: 1, ...over })], {
            replies: [reply(2)],
            answers,
            kind,
        });
        await showThread();
        // The header is drawn by the navigation.
        const { headerRight } = mockHeader as { headerRight?: () => React.ReactElement };
        await screen.rerender(
            <>
                <ThreadScreen chatId="c1" rootId="m00001" />
                {headerRight?.()}
            </>
        );
        await settle();
        return made;
    };

    test("its task and its note are shown, and opened", async () => {
        await open({
            [TASK]: [{ id: 7, displayId: "KSK-7", title: "Print", status: { status: "WIP" } }],
            [NOTE]: [
                { noteId: 9, title: "A page", parentNoteId: 8 },
                { noteId: 8, title: "Samples", parentNoteId: null },
            ],
            [PREFERENCES]: { muted_targets: [] },
        });
        expect(screen.getByRole("header", { name: "From this message" })).toBeOnTheScreen();
        await fireEvent.press(screen.getByLabelText("Open task: Print, KSK-7, In progress"));
        expect(mockRouter.push).toHaveBeenLastCalledWith("/task/7");
        await fireEvent.press(screen.getByLabelText("Open note: Samples"));
        expect(mockRouter.push).toHaveBeenLastCalledWith("/note/8?kind=chat");
    });

    const row = (id: number, title: string, status: string) => ({
        ...{ id, displayId: `KSK-${id}`, title },
        status: { status },
    });

    test("each of its tasks has a row, and one more can be made", async () => {
        const { capture } = await open({
            ...nothing,
            [TASK]: [row(7, "Print", "WIP"), row(8, "Ink", "Closed"), row(9, "Paper", "Open")],
        });
        expect(
            screen.getAllByLabelText(/^Open task: /).map((one) => one.props.accessibilityLabel)
        ).toEqual([
            "Open task: Print, KSK-7, In progress",
            "Open task: Ink, KSK-8, Closed",
            "Open task: Paper, KSK-9, Open",
        ]);
        await fireEvent.press(screen.getByLabelText("Open task: Ink, KSK-8, Closed"));
        expect(mockRouter.push).toHaveBeenLastCalledWith("/task/8");
        // The rows open them: the menu does not name one of the three.
        expect(offers().slice(0, 2)).toEqual(["Create task", "Create note"]);
        await choose("Create task");
        expect(capture.get().draft).toMatchObject({
            kind: "task",
            thread: { kind: 1, chatId: "c1", rootId: "m00001" },
        });
    });

    test.each([
        ["made from the thread", {}],
        ["made from its first message", { taskId: 7 }],
    ])("with one task, %s, the menu opens it and offers another", async (_, over) => {
        await open({ ...nothing, [TASK]: [row(7, "Print", "WIP")] }, over as never);
        expect(offers().slice(0, 3)).toEqual(["Open task", "Create task", "Create note"]);
        await choose("Open task");
        expect(mockRouter.push).toHaveBeenLastCalledWith("/task/7");
    });

    test("without them they can be made: a task in quick capture, tied to the thread", async () => {
        const { capture } = await open(nothing);
        expect(screen.queryByLabelText(/^Open /)).toBeNull();
        // No menu inside it: the message itself is held for the rest.
        expect(offers()).toEqual([
            ...["Create task", "Create note", "Copy link", "Mute notifications"],
        ]);
        await choose("Create task");
        expect(capture.get().draft).toMatchObject({
            kind: "task",
            text: "Text 1",
            thread: { kind: 1, chatId: "c1", rootId: "m00001" },
        });
    });

    test("a note is made once, and opened", async () => {
        const { writes } = await open(nothing);
        let answer = (_: object) => {};
        writes.post.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        await choose("Create note");
        await choose("Create note");
        expect(writes.post).toHaveBeenCalledTimes(1);
        expect(writes.post).toHaveBeenCalledWith(
            NOTE,
            expect.objectContaining({ is_thread: true, thread_id: "m00001", title: "Text 1" })
        );
        await act(async () => answer({ noteId: 31, title: "Text 1" }));
        expect(mockRouter.push).toHaveBeenLastCalledWith("/note/31?kind=chat");
        expect(screen.getByLabelText("Open note: Text 1")).toBeOnTheScreen();
    });

    test("a note that was not made says why", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const { writes } = await open(nothing);
        writes.post.mockRejectedValue(new ApiError("offline"));
        await choose("Create note");
        expect(alert).toHaveBeenCalledWith(
            "The note was not made",
            "You’re offline. Try again when you’re connected."
        );
        alert.mockRestore();
    });

    /** The navigation draws the title from what the screen says last. */
    const mutedMark = () => (mockHeader.headerTitle!().props as { muted: string | null }).muted;

    test("it is muted, and the other muted ones are kept", async () => {
        const { writes } = await open(nothing);
        expect(mutedMark()).toBeNull();
        await choose("Mute notifications");
        const mine = { target_type: "thread", target_id: "m00001", chat_type: 1 };
        expect(writes.put).toHaveBeenCalledWith(PREFERENCES, {
            muted_targets: [other, { ...mine, label: "Ben Okafor: Text 1" }],
        });
        expect(mutedMark()).toBe("Muted");
    });

    test("a mute that fails is taken back, and says so", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const { writes } = await open(nothing);
        writes.put.mockRejectedValue(new ApiError("server", 500));
        await choose("Mute notifications");
        expect(alert).toHaveBeenCalledTimes(1);
        expect(mutedMark()).toBeNull();
        alert.mockRestore();
    });

    test("in a project the thread is about its task: nothing else is made", async () => {
        await open({ [PREFERENCES]: { muted_targets: [] } }, { taskId: 12 } as never, 3);
        expect(offers()).toEqual([...["Open task", "Copy link", "Mute notifications"]]);
    });

    test("what the server has not said is not offered", async () => {
        await open({});
        expect(offers()).toEqual(["Copy link"]);
    });
});

test("the replies under a message open its thread", async () => {
    await setup([message(1, { replyCount: 2 })], { replies: [reply(2), reply(3)] });
    await show();
    expect(screen.getByText(/^Last at Yesterday/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("2 replies"));
    expect(mockRouter.push).toHaveBeenCalledWith("/chat/c1/thread/m00001");
});

test("a thread: the message, its replies from the oldest on, and an answer", async () => {
    const { sent, chats } = await setup([message(1, { replyCount: 2 })], {
        replies: [reply(2), reply(3)],
    });
    await showThread();
    const texts = () => screen.getAllByText(/^Text \d$/).map((one) => one.props.children);
    expect(texts().flat()).toHaveLength(3);
    expect(screen.getByLabelText("2 replies")).toBeOnTheScreen();
    await fireEvent.changeText(field(), "On it");
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent.at(-1)).toMatchObject({ parent_id: "m00001", body_text: "On it" });
    expect(screen.getAllByText("On it")).toHaveLength(1);
    expect(chats.get().drafts).toEqual({});
    // A tap on a reply has no thread to open, so it shows what can be done.
    await fireEvent.press(screen.getByText("Text 2"));
    await settle();
    expect(choice("Copy")).toBeOnTheScreen();
    expect(choice("Reply")).toBeNull();
});

test("a reply can also be sent to the chat, once", async () => {
    const { did, sent } = await setup([message(1, { replyCount: 1 })], { replies: [reply(2)] });
    await showThread();
    await fireEvent.changeText(screen.getByLabelText("Message"), "For everyone");
    const box = () => screen.getByRole("checkbox", { name: "Also send to the chat" });
    expect(box()).not.toBeChecked();
    // Nothing to send, or a name being chosen: the box is out of the way.
    await fireEvent.changeText(screen.getByLabelText("Message"), "");
    expect(screen.queryByRole("checkbox", { name: "Also send to the chat" })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Message"), "For @");
    expect(screen.queryByRole("checkbox", { name: "Also send to the chat" })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Message"), "For everyone");
    await fireEvent.press(box());
    expect(box()).toBeChecked();
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent.at(-1)).toMatchObject({ parent_id: "m00001", also_in_channel: true });
    await fireEvent.changeText(screen.getByLabelText("Message"), "Only here");
    expect(box()).not.toBeChecked();
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent.at(-1)).not.toHaveProperty("also_in_channel");
    expect(did).not.toHaveBeenCalledWith("channel.member.add", expect.anything());
});

test("a thread without replies, and one that could not be loaded", async () => {
    await setup([message(1)]);
    const first = await showThread();
    expect(screen.getByText("No replies yet")).toBeOnTheScreen();
    await act(async () => first.unmount());
    await setup([message(1)], { down: true });
    await showThread();
    expect(screen.getByText("Couldn’t load the replies")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
    expect(field()).toBeOnTheScreen();
});

test("a thread loads its older replies when it is opened", async () => {
    await setup([message(1, { replyCount: 3 })], {
        replies: [reply(4)],
        older: [reply(2), reply(3)],
    });
    await render(<ThreadScreen chatId="c1" rootId="m00001" />);
    await settle();
    expect(screen.getByText("Text 2")).toBeOnTheScreen();
    expect(screen.getByLabelText("3 replies")).toBeOnTheScreen();
});

test("older replies that could not be loaded have a line and another try", async () => {
    const { link } = await setup([message(1, { replyCount: 3 })], {
        replies: [reply(4)],
        older: [reply(2), reply(3)],
    });
    link.olderDown = true;
    await render(<ThreadScreen chatId="c1" rootId="m00001" />);
    await settle();
    expect(screen.getByText("Couldn’t load older replies")).toBeOnTheScreen();
    expect(screen.queryByText("Text 2")).toBeNull();
    link.olderDown = false;
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByText("Text 2")).toBeOnTheScreen();
    expect(screen.queryByText("Couldn’t load older replies")).toBeNull();
});

test("what is read a screen down stays in place when older replies arrive", async () => {
    const replies = Array.from({ length: 40 }, (_, i) => reply(i + 2));
    await setup([message(1, { replyCount: 40 })], { replies });
    await render(<ThreadScreen chatId="c1" rootId="m00001" />);
    await settle();
    const list = () => screen.getByTestId("thread");
    const scrollTo = (y: number) =>
        fireEvent.scroll(list(), {
            nativeEvent: {
                contentOffset: { y },
                contentSize: { height: 4_000 },
                layoutMeasurement: { height: 600 },
            },
        });
    // At its top the replies that come appear under the message.
    await scrollTo(100);
    expect(list().props.maintainVisibleContentPosition).toBeUndefined();
    await scrollTo(1_200);
    // One more than asked for: the list counts its header, the message, as a row.
    expect(list().props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 1 });
});

test("a new reply draws its own row and nothing else in a long thread", async () => {
    const replies = Array.from({ length: 300 }, (_, i) => reply(i + 2));
    const { store } = await setup([message(1, { replyCount: 300 })], { replies });
    await showThread();
    drawn.mockClear();
    await act(() => store.save(reply(900)));
    await settle();
    expect(drawn.mock.calls.length).toBeLessThanOrEqual(1);
});

test("a chat shows that a reply in one of its threads was not sent", async () => {
    const { sync, link } = await setup([message(1)]);
    link.answer = { ok: false, code: "FORBIDDEN", status: 403 };
    await sync.write({ channelId: "c1", parentId: "m00001", body: [], bodyText: "late" });
    await show();
    await fireEvent.press(screen.getByText("A reply was not sent"));
    expect(mockRouter.push).toHaveBeenCalledWith("/chat/c1/thread/m00001");
});

test("a long thread opens at its message, and follows a new reply only at the end", async () => {
    const replies = Array.from({ length: 40 }, (_, i) => reply(i + 2));
    const { store } = await setup([message(1, { replyCount: 40 })], { replies });
    const toEnd = jest.spyOn(FlatList.prototype, "scrollToEnd").mockImplementation(() => {});
    await showThread();
    const list = () => screen.getByTestId("thread");
    const size = (height: number) => fireEvent(list(), "contentSizeChange", 400, height);
    await fireEvent(list(), "layout", { nativeEvent: { layout: { height: 700 } } });
    await size(600);
    await size(4000);
    expect(toEnd).not.toHaveBeenCalled();
    await act(() => store.save(reply(900)));
    await settle();
    await size(4060);
    expect(toEnd).not.toHaveBeenCalled();
    await fireEvent.scroll(list(), {
        nativeEvent: {
            contentOffset: { y: 3360 },
            contentSize: { height: 4060 },
            layoutMeasurement: { height: 700 },
        },
    });
    await act(() => store.save(reply(901)));
    await settle();
    await size(4120);
    expect(toEnd).toHaveBeenCalledTimes(1);
});

test("a short thread follows a new reply, also when its layout events were lost", async () => {
    const { store } = await setup([message(1, { replyCount: 1 })], { replies: [reply(2)] });
    const toEnd = jest.spyOn(FlatList.prototype, "scrollToEnd").mockImplementation(() => {});
    toEnd.mockClear();
    const measure = measures({ view: 120, list: 700 });
    await showThread();
    measure.mockRestore();
    const list = () => screen.getByTestId("thread");
    expect(list().props.scrollIndicatorInsets).toEqual({ bottom: 128 });
    await fireEvent(list(), "contentSizeChange", 400, 600);
    await act(() => store.save(reply(900)));
    await settle();
    await fireEvent(list(), "contentSizeChange", 400, 660);
    expect(toEnd).toHaveBeenCalledTimes(1);
});

test("the message shown in its menu cannot be opened there", async () => {
    await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    // The chat behind the menu is hidden from VoiceOver.
    const [preview] = screen.getAllByLabelText(/Text 1$/);
    expect(preview!.props.accessibilityActions).toBeUndefined();
    await fireEvent.press(preview!);
    expect(mockRouter.push).not.toHaveBeenCalled();
});

// A list takes every touch over it, so a press area under it is never reached by a finger. A test
// press calls the handler and cannot tell, so this looks at where the area is.
test("the press that closes the menu is in its list, behind the cards", async () => {
    await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    const beside = screen.getByRole("button", { name: "Close" });
    let around = beside.parent;
    while (around && around.type !== "RCTScrollView") around = around.parent;
    expect(around).toBeTruthy();
    // The first child is drawn under the cards that follow it.
    expect(beside.parent!.children[0]).toBe(beside);
    await fireEvent.press(beside);
    await menuGone();
    expect(choice("Copy")).toBeNull();
});

test("saving one edit leaves the next one alone", async () => {
    const { did } = await setup([message(1, own), message(2, own)]);
    await show();
    await openMenu("Text 1");
    await pick("Edit");
    let answer = (_: unknown) => {};
    did.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fireEvent.changeText(screen.getByLabelText("Edit message"), "Text one");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await openMenu("Text 2");
    await pick("Edit");
    await fireEvent.changeText(screen.getByLabelText("Edit message"), "Text two");
    await act(async () => answer({ ok: true }));
    await settle();
    expect(screen.getByLabelText("Edit message").props.value).toBe("Text two");
});

test("the people are asked for again when that failed", async () => {
    const { data } = await setup([message(1)]);
    const people = data.people;
    data.people = jest.fn(async () => null) as never;
    await show();
    await fireEvent.changeText(field(), "@");
    await settle();
    expect(screen.queryByRole("button", { name: "Mention 佐藤 美咲" })).toBeNull();
    data.people = people;
    await fireEvent.changeText(field(), "@x @");
    await settle();
    expect(screen.getByRole("button", { name: "Mention 佐藤 美咲" })).toBeOnTheScreen();
});

describe("photos and files", () => {
    const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000400000003", "hex");
    const original = (name: string, content: Buffer | string = PNG, mime = "image/png") => {
        const uri = join(tmpdir(), `genos-test-${randomUUID()}`);
        writeFileSync(uri, content);
        return { uri, name, mime };
    };
    /** Taps + and one of the ways: photos, camera, files. */
    const add = async (index: number) => {
        const ways = menuChoices("Add to your message");
        expect(ways).toEqual(["Photos", "Camera", "Files", "GIF"]);
        await chooseFrom("Add to your message", ways[index]!);
        await settle();
    };
    const send = async () => {
        await fireEvent.press(screen.getByRole("button", { name: "Send" }));
        await settle();
    };

    test("a photo without a word: chosen, removed, chosen again, sent with its progress", async () => {
        const { uploads, sent } = await setup([message(1)]);
        await show();
        jest.mocked(picker.pickPhotos).mockImplementation(async () => [original("sign.png")]);
        await add(0);
        expect(screen.getByLabelText("Photo sign.png")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: "Remove sign.png" }));
        await settle();
        expect(screen.queryByLabelText("Photo sign.png")).toBeNull();
        expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
        await add(0);
        await send();
        // It left the field, and waits in the chat.
        expect(screen.queryByRole("button", { name: "Remove sign.png" })).toBeNull();
        expect(
            screen.getByText("Sending, 42%", { includeHiddenElements: true })
        ).toBeOnTheScreen();
        const row = screen.getByLabelText(/^Mika Lund, .+ Photo sign\.png\. Not sent yet$/);
        expect(row.props.accessibilityActions).toContainEqual({ name: "activate" });
        expect(sent).toEqual([]);
        uploads[0]!.end(201, { url: "https://api.example.test/media/a.png" });
        await settle();
        expect(sent).toHaveLength(1);
        expect(screen.queryByText("Sending, 42%")).toBeNull();
    });

    test("one that is still being sent can be taken back", async () => {
        const { store, uploads, sent } = await setup([message(1)]);
        await show();
        jest.mocked(picker.pickFiles).mockResolvedValue([
            original("hours.pdf", "%PDF-1.7", "application/pdf"),
        ]);
        await add(2);
        await fireEvent.changeText(field(), "Here");
        await send();
        expect(uploads).toHaveLength(1);
        expect(menuChoices("Not sent yet")).toEqual(["Copy", "Delete"]);
        await chooseFrom("Not sent yet", "Delete");
        await settle();
        expect(await store.unsent()).toEqual([]);
        expect(screen.queryByText("Here")).toBeNull();
        expect(sent).toEqual([]);
    });

    test("too large is told at once, with the limit; the server's own answer in the row", async () => {
        const { uploads } = await setup([message(1)]);
        await show();
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const large = Buffer.alloc(1024 * 1024 + 1, 1);
        jest.mocked(picker.pickFiles).mockResolvedValue([
            original("film.mov", large, "video/mp4"),
        ]);
        await add(2);
        expect(alert).toHaveBeenCalledWith(
            "Too large to send",
            "film.mov\n\nUp to 1 MB per file."
        );
        expect(uploads).toEqual([]);
        jest.mocked(picker.pickPhotos).mockResolvedValue([original("sign.png")]);
        await add(0);
        await send();
        uploads[0]!.end(413, { error: "x", limit_mb: 5 });
        await settle();
        expect(screen.getByLabelText("Not sent: a file is larger than 5 MB")).toBeOnTheScreen();
    });

    test("no camera, and a picture that cannot be read: each is told", async () => {
        const { outgoing } = await setup([message(1)]);
        await show();
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        jest.mocked(picker.takePhoto).mockResolvedValue(null);
        await add(1);
        expect(alert.mock.lastCall![0]).toBe("Genos can’t use the camera");
        jest.mocked(picker.pickPhotos).mockResolvedValue([original("a.heic"), original("b.png")]);
        jest.mocked(picker.prepare).mockRejectedValueOnce(new Error("no picture"));
        await add(0);
        expect(alert.mock.lastCall![0]).toBe("Couldn’t add it");
        expect(outgoing.chosen("c1").map(({ name }) => name)).toEqual(["b.png"]);
    });

    test("a message that cannot be kept gives the files back to the field", async () => {
        const { store } = await setup([message(1)]);
        await show();
        jest.spyOn(Alert, "alert").mockImplementation(() => {});
        jest.mocked(picker.pickPhotos).mockResolvedValue([original("sign.png")]);
        await add(0);
        jest.spyOn(store, "addUnsent").mockRejectedValueOnce(new Error("full"));
        await send();
        expect(screen.getByLabelText("Photo sign.png")).toBeOnTheScreen();
    });

    test("a photo that is still being made ready holds the message, also after coming back", async () => {
        await setup([message(1)]);
        const { unmount } = await show();
        jest.mocked(picker.pickPhotos).mockResolvedValue([original("sign.png")]);
        let ready = () => {};
        jest.mocked(picker.prepare).mockImplementationOnce(
            (one) => new Promise((done) => (ready = () => done(one)))
        );
        await add(0);
        await unmount();
        await show();
        await fireEvent.changeText(field(), "Here");
        expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
        ready();
        await settle();
        expect(screen.getByLabelText("Photo sign.png")).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    });
});

test.each([
    ["a channel", { kind: 3, title: "Kiosk launch", memberCount: 8 }, "8 members"],
    ["a group", { kind: 2, title: "Design review", memberCount: 3 }, "3 members"],
    ["a direct chat", { kind: 1, memberCount: null }, null],
])("the bar says how many are in %s", async (_, row, words) => {
    const { chats } = await setup([message(1)]);
    chats.onEvent("channel.updated", { id: "c1", ...row });
    await show();
    const bar = await render(mockHeader.headerTitle!());
    // A long name ends before the bar's buttons.
    const room = Dimensions.get("window").width - 152;
    expect(bar.getByRole("header")).toHaveStyle({ maxWidth: room });
    // A chat of two has its name and picture only.
    if (!words) return expect(bar.queryByText(/member/)).toBeNull();
    expect(bar.getByText(words)).toBeOnTheScreen();
});

describe("search and one message", () => {
    const pause = (ms: number) =>
        act(async () => void (await new Promise((done) => setTimeout(done, ms))));
    const many = Array.from({ length: 120 }, (_, i) => message(i));
    const text = (n: number) => screen.queryByText(`Text ${n}`);

    test("search in the chat: its messages, over the chat, and the field makes room", async () => {
        await setup(many);
        await show();
        const search = screen.getByLabelText("Search this chat");
        await fireEvent(search, "focus");
        expect(screen.queryByLabelText("Message")).toBeNull();
        await fireEvent.changeText(search, "text 7");
        await pause(550);
        const rows = screen.getAllByRole("button", { name: /^Ben Okafor\. Text \d+\./ });
        // 7, 70 to 79, and the others with a 7; the newest first.
        expect(rows[0]!.props.accessibilityLabel).toMatch(/Text 117/);
        await fireEvent.press(rows[0]!);
        expect(mockRouter.push).toHaveBeenLastCalledWith("/chat/c1?messageId=m00117");
        await fireEvent.changeText(search, "");
        await fireEvent(search, "blur");
        expect(screen.getByLabelText("Message")).toBeOnTheScreen();
        expect(text(119)).toBeOnTheScreen();
    });

    test("a new name of the chat reaches the bar while it is searched, and the search stays", async () => {
        const { store, chats } = await setup(many);
        await show();
        const search = screen.getByLabelText("Search this chat");
        await fireEvent(search, "focus");
        await fireEvent.changeText(search, "text 117");
        await pause(550);
        const [chat] = await store.chats();
        const group = { kind: 3, title: "New name", memberCount: 1 };
        await act(async () => chats.onEvent("channel.updated", { ...chat, ...group }));
        expect(mockHeader).toMatchObject({ title: "New name" });
        expect(screen.getAllByRole("button", { name: /Text 117/ })).toHaveLength(1);
    });

    test("a changed text is still there after a search", async () => {
        await setup([message(1, own)]);
        await show();
        await openMenu("Text 1");
        await pick("Edit");
        await fireEvent.changeText(screen.getByLabelText("Edit message"), "Text one");
        const search = screen.getByLabelText("Search this chat");
        await fireEvent(search, "focus");
        await fireEvent.changeText(search, "text");
        expect(screen.queryByLabelText("Edit message")).toBeNull();
        await fireEvent.changeText(search, "");
        await fireEvent(search, "blur");
        expect(screen.getByLabelText("Edit message").props.value).toBe("Text one");
    });

    test("opened at a message: it is marked and said, and one button leads to the end", async () => {
        await setup(many);
        const ready = jest.fn();
        await render(<ChatScreen id="c1" messageId="m00050" onReady={ready} />);
        await pause(1_300);
        expect(ready).toHaveBeenCalled();
        expect(text(50)).toBeOnTheScreen();
        expect(text(119)).toBeNull();
        expect(screen.getAllByTestId("found")).toHaveLength(1);
        expect(screen.getByLabelText(/^Found message\. Ben Okafor/)).toHaveTextContent(/Text 50/);
        await fireEvent.press(screen.getByRole("button", { name: "Newest messages" }));
        await settle();
        expect(text(119)).toBeOnTheScreen();
        expect(screen.queryByTestId("found")).toBeNull();
        expect(screen.queryByRole("button", { name: "Newest messages" })).toBeNull();
    });

    test("what was read long ago does not become the last thing that was read", async () => {
        const { reads, store, chats } = await setup(many);
        let see: (m: Message) => void = () => {};
        function Probe() {
            see = useRead("c1", undefined, true);
            return null;
        }
        AppState.currentState = "active";
        await render(<Probe />);
        await act(async () => see(message(50)));
        expect(reads.seen).not.toHaveBeenCalled();
        await store.putChats([{ ...chat, unreadCount: 2, lastReadSeq: 100 }], []);
        await act(() => chats.open());
        await act(async () => see(message(99)));
        expect(reads.seen).not.toHaveBeenCalled();
        await act(async () => see(message(101)));
        expect(reads.seen).toHaveBeenCalledTimes(1);
    });

    test("a message written there goes to the end of the chat, and the chat with it", async () => {
        await setup(many);
        await render(<ChatScreen id="c1" messageId="m00050" />);
        await settle();
        await type("On my way");
        await settle();
        expect(screen.getByText("On my way")).toBeOnTheScreen();
        expect(text(119)).toBeOnTheScreen();
    });

    test("a message that is gone: the chat as always, with one line about it", async () => {
        await setup(many);
        await render(<ChatScreen id="c1" messageId="m09999" />);
        await settle();
        expect(screen.getByText("This message isn’t available any more.")).toBeOnTheScreen();
        expect(text(119)).toBeOnTheScreen();
    });

    test("a message that cannot be fetched can be tried again, or left", async () => {
        await setup(many, { lost: true });
        await render(<ChatScreen id="c1" messageId="m09999" />);
        await settle();
        expect(screen.getByText("Couldn’t load this message")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
        await settle();
        await fireEvent.press(screen.getByRole("button", { name: "Newest messages" }));
        await settle();
        expect(text(119)).toBeOnTheScreen();
    });

    test("a thread opened at a reply marks it, and says when it is gone", async () => {
        const replies = [1, 2, 3].map((n) =>
            message(500 + n, { isThreadReply: true, threadRootId: "m00005" })
        );
        await setup([message(5, { replyCount: 3 })], { replies });
        const view = await render(<ThreadScreen chatId="c1" rootId="m00005" messageId="m00502" />);
        await pause(1_300);
        expect(screen.getByLabelText(/^Found message/)).toHaveTextContent(/Text 502/);
        await view.rerender(
            <ThreadScreen key="b" chatId="c1" rootId="m00005" messageId="m00599" />
        );
        await pause(300);
        expect(screen.queryByTestId("found")).toBeNull();
        expect(screen.getByText("This message isn’t available any more.")).toBeOnTheScreen();
    });
});

test("the bar follows a chat that drops to one member, and one that grows again", async () => {
    const { chats } = await setup([message(1)]);
    const group = { id: "c1", kind: 2, title: "Design review", memberCount: 8 };
    chats.onEvent("channel.updated", group);
    await show();
    expect(mockHeader.headerTitle).toBeDefined();

    await act(() =>
        chats.onEvent("channel.updated", { ...group, title: "Kiosk review", memberCount: 1 })
    );
    expect(mockHeader.title).toBe("Kiosk review");
    // Then the bar has the name alone.
    const one = await render(mockHeader.headerTitle!());
    expect(one.getByText("Kiosk review")).toBeOnTheScreen();
    expect(one.queryByText(/member/)).toBeNull();

    await act(() => chats.onEvent("channel.updated", { ...group, memberCount: 2 }));
    const bar = await render(mockHeader.headerTitle!());
    expect(bar.getByText("2 members")).toBeOnTheScreen();
});

test("an archived chat has its name, says that it is only to be read, and where the plan ends", async () => {
    const { store, data } = await setup([
        message(1, { sender: { userId: "me", userName: "Mika" } }),
    ]);
    await store.putChats([], ["c1"]);
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    running.push(chats);
    const members = [{ userId: "b", user: { userName: "Ben" } }];
    const channel = { id: "c1", kind: 2, title: "Launch 2025", archived: true };
    const api = { get: async () => ({ channel, members }) } as unknown as Api;
    const profiles = createChatProfiles({ store, api, teamId: "t", listed: () => false });
    Object.assign(data, { chats, chatProfiles: { ...profiles, hiddenAfter: async () => 90 } });
    await show();
    await settle();

    expect(mockHeader.title).toBe("Launch 2025");
    expect(
        screen.getByText("This group is archived. Nobody can write here now.")
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText("Message")).toBeNull();
    // What a message says can be taken along; nothing in it can be changed.
    await openMenu("Text 1");
    expect(choice("Copy")).toBeOnTheScreen();
    for (const name of ["Reply", "Edit", "Delete"]) expect(choice(name)).toBeNull();
    expect(screen.queryByRole("button", { name: "More reactions" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await menuGone();
    // Up to the first message that can be read.
    const [open] = [...data.rooms] as { loadOlder(): Promise<void> }[];
    await act(() => open!.loadOlder());
    await settle();
    expect(screen.getByText("Messages older than 90 days are hidden.")).toBeOnTheScreen();
    const bar = await render(mockHeader.headerTitle!());
    await fireEvent.press(bar.getByRole("button", { name: "Launch 2025" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/chat/c1/profile");
});

const PARTY = { name: "party", url: "https://api.example.test/media/team_emoji/p.png" };
/** What the team has, as it was kept at an earlier start. */
const withTeamEmoji = async (store: { setMark(key: string, value: string): Promise<void> }) => {
    await store.setMark("emoji.team", JSON.stringify([{ ...PARTY, builtIn: false }]));
};

test("the + of the menu opens the picker, and what is chosen there is only ever added", async () => {
    const { did } = await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    await fireEvent.press(screen.getByRole("button", { name: "More reactions" }));
    await menuGone();
    expect(mockRouter.push).toHaveBeenCalledWith("/emoji");
    await act(async () => answerEmoji("🚀"));
    await settle();
    expect(did).toHaveBeenLastCalledWith("reaction.add", expect.objectContaining({ emoji: "🚀" }));
    expect(screen.getByRole("button", { name: "🚀 1" })).toBeOnTheScreen();

    // The same one again does not take it back.
    did.mockClear();
    await openMenu("Text 1");
    await fireEvent.press(screen.getByRole("button", { name: "More reactions" }));
    await menuGone();
    await act(async () => answerEmoji("🚀"));
    await settle();
    expect(did).not.toHaveBeenCalled();
});

test("the row above the menu starts with what the person chose on the web", async () => {
    const { store, emoji } = await setup([message(1)]);
    await store.setMark("emoji.quick", JSON.stringify(["✅", "👀"]));
    await emoji.open();
    await show();
    await openMenu("Text 1");
    const offered = screen
        .getAllByRole("button", { name: /^React with/ })
        .map((one) => one.props.accessibilityLabel);
    expect(offered).toEqual(["✅", "👀", "👍", "🎉", "❤️"].map((one) => `React with ${one}`));
});

test("the last chip of the reactions opens the picker", async () => {
    const reactions = [{ id: "r", emoji: "👍", user: { userId: "ben", userName: "Ben Okafor" } }];
    const { did } = await setup([message(1, { reactions })]);
    await show();
    await fireEvent.press(screen.getByRole("button", { name: "Add a reaction" }));
    await settle();
    expect(mockRouter.push).toHaveBeenCalledWith("/emoji");
    await act(async () => answerEmoji("🚀"));
    await settle();
    expect(did).toHaveBeenLastCalledWith("reaction.add", expect.objectContaining({ emoji: "🚀" }));
});

test("a long press on a reaction asks who gave it", async () => {
    const reactions = [{ id: "r", emoji: "👍", user: { userId: "ben", userName: "Ben Okafor" } }];
    await setup([message(1, { reactions })]);
    await show();
    await fireEvent(screen.getByRole("button", { name: "👍 1" }), "longPress");
    expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: "/reactions",
        params: { messageId: "m00001", emoji: "👍" },
    });
    // VoiceOver reads the message as one, so it has an action for it.
    mockRouter.push.mockClear();
    const row = screen.getByLabelText(/Text 1/);
    const who = (row.props.accessibilityActions as { name: string; label: string }[]).find(
        (one) => one.label === "Who reacted"
    )!;
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: who.name } });
    expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: "/reactions",
        params: { messageId: "m00001" },
    });
});

// Where the cursor is, only the native field knows: the stand-in puts it at the end.
test("the emoji button hands the choice to the field, and it is sent as the web does", async () => {
    const { store, emoji, sent } = await setup([message(1)]);
    await withTeamEmoji(store);
    await emoji.open();
    await show();
    await fireEvent.changeText(field(), "Well done");
    await fireEvent.press(screen.getByRole("button", { name: "Add emoji" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/emoji");
    await act(async () => answerEmoji(":party:"));
    expect(field().props.value).toBe("Well done:party: ");
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(sent).toHaveLength(1);
    expect((sent[0] as { body: { content: unknown[] }[] }).body[0]!.content).toContainEqual({
        type: "customEmoji",
        props: PARTY,
    });
});

test("a team emoji that the phone holds stands in the field as its picture, and is sent by name", async () => {
    const { store, emoji, sent, data } = await setup([message(1)]);
    const pictures = {
        find: () => "file:///small/party.webp",
        subscribe: () => () => {},
        ready: () => true,
    };
    Object.assign(data, { pictures });
    await withTeamEmoji(store);
    await emoji.open();
    await show();
    await fireEvent.changeText(field(), "Well done");
    await fireEvent.press(screen.getByRole("button", { name: "Add emoji" }));
    await act(async () => answerEmoji(":party:"));
    expect(enriched.html).toContain('<img src="file:///small/party.webp"');
    expect(enriched.html).not.toContain(":party:");
    // VoiceOver is told the name, which a picture does not say.
    expect(field().props.accessibilityValue).toEqual({ text: "Well done:party:" });
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect((sent[0] as { body: { content: unknown[] }[] }).body[0]!.content).toContainEqual({
        type: "customEmoji",
        props: PARTY,
    });
});

test("an emoji put into a formatted draft is a picture again when the chat is opened again", async () => {
    const { store, emoji, data, chats } = await setup([message(1)]);
    Object.assign(data, {
        pictures: {
            find: () => "file:///small/party.webp",
            subscribe: () => () => {},
            ready: () => true,
        },
    });
    await withTeamEmoji(store);
    await emoji.open();
    chats.saveDraft("c1", `${RICH}<html>\n<p><b>Well</b></p>\n</html>`);
    const first = await show();
    await fireEvent.press(screen.getByRole("button", { name: "Add emoji" }));
    await act(async () => answerEmoji(":party:"));
    await act(async () => first.unmount());
    expect(chats.get().drafts.c1).toContain('kind="customEmoji"');
    enriched.html = undefined;
    await show();
    expect(enriched.props!.defaultValue).toContain('<img src="file:///small/party.webp"');
});

test("closing the picker without a choice leaves the text as it was", async () => {
    await setup([message(1)]);
    await show();
    await fireEvent.changeText(field(), "Well");
    await fireEvent.press(screen.getByRole("button", { name: "Add emoji" }));
    await act(async () => answerEmoji(null));
    expect(field().props.value).toBe("Well");
});

test("a held message leaves its row empty until it is back, and is felt once", async () => {
    const felt = jest.spyOn(haptics, "caught");
    await setup([message(1), message(2)]);
    await show();
    const rowIsEmpty = () => {
        const all = screen.getAllByLabelText(/Text 1$/, { includeHiddenElements: true });
        const row = all.find((one) => one.props.accessibilityActions)!;
        return StyleSheet.flatten(row.props.style).opacity === 0;
    };
    mockSheet.slow = true;
    await openMenu("Text 1");
    // It is not shown before it is known where everything fits.
    expect(rowIsEmpty()).toBe(false);
    const height = (of: Parameters<typeof fireEvent>[0], points: number) =>
        fireEvent(of, "layout", { nativeEvent: { layout: { height: points } } });
    const held = screen
        .getAllByLabelText(/Text 1$/)
        .find((one) => !one.props.accessibilityActions)!;
    await height(screen.getByRole("button", { name: "More reactions" }), 52);
    await height(held, 80);
    expect(rowIsEmpty()).toBe(false);
    await height(screen.getByRole("menuitem", { name: "Copy" }), 400);
    // Nor before the system has the sheet on the screen: nobody would see it move.
    expect(rowIsEmpty()).toBe(false);
    await act(async () => mockSheet.up());
    mockSheet.slow = false;
    expect(rowIsEmpty()).toBe(true);
    expect(felt).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await menuGone();
    expect(rowIsEmpty()).toBe(false);
    expect(felt).toHaveBeenCalledTimes(1);
});

test("a message without a name of its own waits for the place of its words in the menu", async () => {
    await setup([message(1), message(2)]);
    await show();
    const empty = () =>
        screen
            .getAllByLabelText(/Text 2$/, { includeHiddenElements: true })
            .some(
                (one) =>
                    one.props.accessibilityActions &&
                    StyleSheet.flatten(one.props.style).opacity === 0
            );
    await openMenu("Text 2");
    const height = (of: Parameters<typeof fireEvent>[0], points: number) =>
        fireEvent(of, "layout", { nativeEvent: { layout: { height: points } } });
    const held = screen
        .getAllByLabelText(/Text 2$/)
        .find((one) => !one.props.accessibilityActions)!;
    await height(screen.getByRole("button", { name: "More reactions" }), 52);
    await height(held, 80);
    await height(screen.getByRole("menuitem", { name: "Copy" }), 400);
    // Only the one in the menu has a name here: Text 2 goes on with Text 1.
    await height(within(held).getByText("Ben Okafor"), 20);
    expect(empty()).toBe(true);
});

test("a second tap while the menu goes away gives no second reaction", async () => {
    const { did } = await setup([message(1)]);
    await show();
    await openMenu("Text 1");
    const party = screen.getByRole("button", { name: "React with 🎉" });
    // On the test's own clock: the menu is still going away at each tap, however slow the machine
    // is. On the real one it could be gone before the last.
    jest.useFakeTimers();
    try {
        await fireEvent.press(party);
        await fireEvent.press(party);
        await fireEvent.press(screen.getByRole("button", { name: "React with 👍" }));
        await act(async () => void jest.advanceTimersByTime(motion.change));
    } finally {
        jest.useRealTimers();
    }
    await menuGone();
    expect(screen.queryByRole("button", { name: "React with 👍" })).toBeNull();
    expect(did.mock.calls.filter(([what]) => what === "reaction.add")).toHaveLength(1);
});

test("the keyboard comes back after what stays in the chat, not after what leaves it", async () => {
    await setup([message(1)]);
    await show();
    jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
    const away = jest.spyOn(Keyboard, "dismiss");
    const back = jest.spyOn(KeyboardController, "setFocusTo");
    await openMenu("Text 1");
    expect(away).toHaveBeenCalledTimes(1);
    await pick("Copy");
    expect(back).toHaveBeenCalledTimes(1);
    await openMenu("Text 1");
    await pick("Remind me…");
    expect(back).toHaveBeenCalledTimes(1);
    await openMenu("Text 1");
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await menuGone();
    expect(back).toHaveBeenCalledTimes(2);
});

const YES = {
    id: "g",
    title: "Yes GIF",
    url: "https://media.giphy.com/media/g/giphy.gif",
    preview: "https://media.giphy.com/media/g/200w.gif",
    width: 480,
    height: 270,
};
const gifBlock = {
    type: "image",
    props: { name: "Yes GIF", url: `${YES.url}#size=480x270` },
    children: [],
};

test("a GIF waits in the field until it is sent, as on the web", async () => {
    const { sent } = await setup([message(1)]);
    await show();
    await chooseFrom("Add to your message", "GIF");
    expect(mockRouter.push).toHaveBeenCalledWith("/gif");
    await act(async () => answerGif(YES));
    await settle();
    expect(screen.getByLabelText("GIF Yes GIF")).toBeOnTheScreen();
    expect(sent).toHaveLength(0);
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect((sent[0] as { body: unknown[] }).body).toEqual([gifBlock]);
    expect(screen.queryByLabelText("GIF Yes GIF")).toBeNull();
});

test("GIF is offered once, under +, and the words stay", async () => {
    await setup([message(1)]);
    await show();
    expect(screen.queryByRole("button", { name: "Add GIF" })).toBeNull();
    await fireEvent.changeText(field(), "Well");
    await chooseFrom("Add to your message", "GIF");
    expect(mockRouter.push).toHaveBeenCalledWith("/gif");
    await act(async () => answerGif(null));
    expect(field().props.value).toBe("Well");
});

test("the format signs wait behind Aa, and go again", async () => {
    await setup([message(1)]);
    await show();
    await fireEvent(field(), "focus");
    expect(screen.queryByTestId("format-bar")).toBeNull();
    const aa = () => screen.getByRole("button", { name: "Formatting" });
    await fireEvent.press(aa());
    expect(screen.getByRole("button", { name: "Bold" })).toBeOnTheScreen();
    await fireEvent.press(aa());
    expect(screen.queryByTestId("format-bar")).toBeNull();
});

test("colors are offered for marked words only, each row named", async () => {
    await setup([message(1)]);
    await show();
    await fireEvent(field(), "focus");
    await fireEvent.press(screen.getByRole("button", { name: "Formatting" }));
    expect(screen.queryByRole("button", { name: "Colors" })).toBeNull();
    const mark = (end: number) =>
        act(async () =>
            enriched.props!.onChangeSelection!({ nativeEvent: { start: 0, end, text: "" } })
        );
    await mark(4);
    await fireEvent.press(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByRole("button", { name: "Text color: Red" })).toBeOnTheScreen();
    expect(screen.getByText("Highlight", { includeHiddenElements: true })).toBeOnTheScreen();
    await mark(0);
    expect(screen.queryByRole("button", { name: "Text color: Red" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Colors" })).toBeNull();
});

describe("tasks an AI app made one after another", () => {
    const made = (n: number, over: Partial<Message> = {}) =>
        message(n, {
            ...{ taskId: n, displayId: `KSK-${n}`, taskStatus: "Open", bodyText: `Job ${n}` },
            metadata: { via: { kind: "oauth", app: "claude" } },
            ...over,
        });
    const cards = () => screen.getAllByRole("button", { name: /^Job \d, / });

    test("are one card: how many, the newest three, and the rest one tap away", async () => {
        await setup(
            [1, 2, 3, 4, 5].map((n) => made(n)),
            { kind: 3 }
        );
        await show();
        expect(screen.getByRole("header", { name: /via Claude, 5 new tasks$/ })).toBeOnTheScreen();
        expect(cards().map((row) => row.props.accessibilityLabel)).toEqual([
            "Job 3, KSK-3, Open",
            "Job 4, KSK-4, Open",
            "Job 5, KSK-5, Open",
        ]);
        await fireEvent.press(screen.getByRole("button", { name: /^Show all \(5\), / }));
        expect(cards()).toHaveLength(5);
        // With a keyboard up the first tap only puts it away, as on a message.
        jest.spyOn(Keyboard, "isVisible").mockReturnValue(false);
        await fireEvent.press(screen.getByRole("button", { name: "Job 5, KSK-5, Open" }));
        expect(mockRouter.push).toHaveBeenLastCalledWith("/task/5");
    });

    test("stand as they are when they are two, a person's, or reacted to", async () => {
        const mine = { metadata: {} };
        const seen = { reactions: [{ emoji: "👍", user: { userId: "me" } }] };
        await setup([made(1), made(2), made(3, mine), made(4, seen), made(5)], { kind: 3 });
        await show();
        expect(screen.queryByText(/new tasks/)).toBeNull();
        expect(screen.getByText("Job 1")).toBeOnTheScreen();
    });

    test("keep the menu of each message", async () => {
        await setup(
            [1, 2, 3].map((n) => made(n)),
            { kind: 3 }
        );
        await show();
        const row = screen.getByRole("button", { name: "Job 2, KSK-2, Open" });
        await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "menu" } });
        await settle();
        expect(choice("Copy")).toBeOnTheScreen();
    });
});

/** Report and block, which the server can have on or off. */
async function withSafety(data: object, options: Parameters<typeof safetyOf>[0]) {
    const made = await safetyOf(options);
    running.push(made.safety);
    Object.assign(data, { safety: made.safety });
    return made;
}
const benBlocked: [string, string][] = [["ben", "Ben Okafor"]];
const theirAndMine = () => [
    message(2, { sender: { userId: "me", userName: "Mika Lund" } }),
    message(1),
];
test("with report and block off a chat is drawn as without it, and asks only whether", async () => {
    await setup(theirAndMine());
    const today = await show();
    await openMenu("Text 1");
    const before = JSON.stringify(today.toJSON());
    await today.unmount();

    const { data } = await setup(theirAndMine());
    const { asked } = await withSafety(data, { on: false, blocked: benBlocked });
    const off = await show();
    await openMenu("Text 1");
    // The menu is open in both, and no other in one of them.
    expect(choice("Copy")).toBeOnTheScreen();
    expect(JSON.stringify(off.toJSON())).toBe(before);
    expect(screen.queryByText(/Report message/)).toBeNull();
    expect(asked).toEqual(["/api/v2/runtime-config/"]);
});

test("a message of somebody else can be reported, one's own cannot", async () => {
    const { data } = await setup(theirAndMine());
    await withSafety(data, {});
    await show();
    await openMenu("Text 1");
    expect(choice("Report message")).toBeOnTheScreen();
});

test("one's own message has no line to report it", async () => {
    const { data } = await setup(theirAndMine());
    await withSafety(data, {});
    await show();
    await openMenu("Text 2");
    expect(choice("Copy")).toBeOnTheScreen();
    expect(choice("Report message")).toBeNull();
});

test("a direct chat with a blocked person has a line for the field, until unblocked", async () => {
    const { data } = await setup([message(1)]);
    await withSafety(data, { blocked: benBlocked });
    await show();
    expect(screen.getByText("You blocked Ben Okafor.")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Message")).toBeNull();
    // The messages stay.
    expect(screen.getByText("Text 1")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Unblock" }));
    await settle();
    expect(screen.queryByText("You blocked Ben Okafor.")).toBeNull();
    expect(field()).toBeOnTheScreen();
});

test("opening a chat takes the person's unread mark off it", async () => {
    const { chats } = await setup([]);
    const leave = jest.fn();
    const opened = jest.spyOn(chats, "opened").mockReturnValue(leave);
    const view = await show();
    expect(opened).toHaveBeenCalledWith("c1");
    await view.unmount();
    expect(leave).toHaveBeenCalled();
});

test("messages of one person in a row show their name and face once", async () => {
    const at = (minutes: number, over: Partial<Message> = {}) => ({
        tsSent: new Date(START + minutes * 60_000).toISOString(),
        ...over,
    });
    const clara = { userId: "clara", userName: "Clara Lind" };
    const named = () =>
        screen
            .getAllByText(/^(Ben Okafor|Clara Lind|Mika Lund)$/, { includeHiddenElements: true })
            .map((one) => one.props.children);
    const { store } = await setup([
        message(1, at(0)),
        message(2, at(1)),
        message(3, at(2, { editedAt: "x" })),
        message(4, at(3, { sender: clara })),
        // Ten minutes later it begins again.
        message(5, at(13, { sender: clara })),
        message(6, at(14, { sender: clara, metadata: { via: { kind: "oauth", app: "claude" } } })),
        message(7, at(15, { sender: clara })),
        // A reply that is also shown in the chat says who wrote it.
        message(8, at(16, { sender: clara, isThreadReply: true, alsoInChannel: true })),
    ]);
    await show();
    const shown = named().filter((name) => name === "Clara Lind");
    expect(shown).toHaveLength(5);
    // The one written through an AI app has its mark, and it is read out.
    expect(screen.getAllByTestId("via-claude", { includeHiddenElements: true })).toHaveLength(1);
    // Said in words, not only by the mark.
    expect(screen.getByText("via Claude")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Clara Lind, .+, via Claude\. Text 6$/)).toBeOnTheScreen();
    // Each is still read out with its writer and its time.
    expect(screen.getAllByLabelText(/^Ben Okafor, .+\. Text \d$/)).toHaveLength(3);
    // Without a line of its own the time is with "edited".
    expect(screen.getByText(/, edited$/)).toBeOnTheScreen();
    const ben = () => screen.queryAllByText("Ben Okafor").length;
    const before = ben();
    // The first one goes, and the next one says who it is.
    await act(() => store.save({ ...message(1, at(0)), deletedAt: new Date().toISOString() }));
    await settle();
    expect(screen.queryByText("Text 1")).toBeNull();
    expect(ben()).toBe(before);
});

// Report and block next to grouped messages, links and chats that are not in the list.
const viktor = { userId: "vik", userName: "Viktor Hale" };
const clara = { userId: "clara", userName: "Clara Lind" };
const viktorBlocked: [string, string][] = [["vik", "Viktor Hale"]];
/** The names that are written above messages. */
const heads = () =>
    screen
        .queryAllByText(/^(Viktor Hale|Clara Lind)$/, { includeHiddenElements: true })
        .map((one) => one.props.children as string)
        .sort();
const showButton = () => screen.getByRole("button", { name: "2 messages from Viktor Hale. Show" });

test("in a group of messages a blocked person's are one line, and then have one name", async () => {
    const { data } = await setup(
        [
            message(1, { sender: clara }),
            message(2, { sender: clara }),
            message(3, { sender: viktor }),
            message(4, { sender: viktor }),
            message(5, { sender: clara }),
        ],
        { kind: 2 }
    );
    await withSafety(data, { blocked: viktorBlocked });
    await show();
    expect(screen.queryByText("Text 3")).toBeNull();
    expect(heads()).toEqual(["Clara Lind", "Clara Lind"]);
    await fireEvent.press(showButton());
    expect(screen.getByText("Text 4")).toBeOnTheScreen();
    expect(heads()).toEqual(["Clara Lind", "Clara Lind", "Viktor Hale"]);
});

test("a message under one that is folded away says who wrote it", async () => {
    // The list of blocked people could not be read: only the server's mark on a message says it.
    const { data } = await setup(
        [message(1, { sender: viktor, fromBlocked: true }), message(2, { sender: viktor })],
        { kind: 2 }
    );
    const api = {
        get: async (path: string) => {
            if (path === "/api/v2/runtime-config/") return { report_and_block: true };
            throw new Error("down");
        },
    } as unknown as Api;
    const store = { mark: async () => null, setMark: async () => {} };
    const safety = createSafety({ store, api, userId: "me", teamId: "t" });
    running.push(safety);
    await safety.refresh();
    Object.assign(data, { safety });
    await show();
    expect(screen.queryByText("Text 1")).toBeNull();
    expect(screen.getByText("Text 2")).toBeOnTheScreen();
    expect(heads()).toEqual(["Viktor Hale"]);
});

test("in a thread too, a blocked person's replies fold and group", async () => {
    const { data } = await setup([message(1, { sender: clara, replyCount: 3 })], {
        kind: 2,
        replies: [
            reply(2, { sender: viktor }),
            reply(3, { sender: viktor }),
            reply(4, { sender: clara }),
        ],
    });
    await withSafety(data, { blocked: viktorBlocked });
    await showThread();
    expect(screen.queryByText("Text 2")).toBeNull();
    expect(heads()).toEqual(["Clara Lind", "Clara Lind"]);
    await fireEvent.press(showButton());
    expect(screen.getByText("Text 3")).toBeOnTheScreen();
    expect(heads()).toEqual(["Clara Lind", "Clara Lind", "Viktor Hale"]);
});

test("a link to a blocked person's message opens it, with its name", async () => {
    const { data } = await setup([message(1, { sender: clara }), message(2, { sender: viktor })], {
        kind: 2,
    });
    await withSafety(data, { blocked: viktorBlocked });
    await render(<ChatScreen id="c1" messageId="m00002" />);
    await settle();
    expect(screen.getByText("Text 2")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Viktor Hale\. Hide$/ })).toBeOnTheScreen();
    expect(heads()).toEqual(["Clara Lind", "Viktor Hale"]);
});

test("a chat with a blocked person that is not in the list yet has no message field", async () => {
    const { store, data } = await setup([]);
    await store.putChats([], ["c1"]);
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    running.push(chats);
    const channel = { id: "c1", kind: 1, dmPartner: { userId: "ben", userName: "Ben Okafor" } };
    const api = { get: async () => ({ channel, members: [] }) } as unknown as Api;
    const profiles = createChatProfiles({ store, api, teamId: "t", listed: () => false });
    Object.assign(data, { chats, chatProfiles: { ...profiles, hiddenAfter: async () => null } });
    await withSafety(data, { blocked: benBlocked });
    await show();
    await settle();
    expect(screen.getByText("You blocked Ben Okafor.")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Message")).toBeNull();
});

// The chat's own page, its pins and its archive next to grouped messages, links and blocks.
/** The chat is in the archive: it is not in the list, and is only read. */
async function archive(
    { store, data }: Awaited<ReturnType<typeof setup>>,
    channel: object = { kind: 2, title: "Launch 2025" }
) {
    await store.putChats([], ["c1"]);
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    running.push(chats);
    const api = {
        get: async () => ({ channel: { id: "c1", archived: true, ...channel }, members: [] }),
    } as unknown as Api;
    const profiles = createChatProfiles({ store, api, teamId: "t", listed: () => false });
    Object.assign(data, { chats, chatProfiles: { ...profiles, hiddenAfter: async () => null } });
}
const pinnedIn = (data: object, ...pinned: Message[]) => {
    const pins = {
        list: pinned.map((one) => ({ message: one, by: "Clara" })),
        hidden: 0,
        limit: 50,
    };
    Object.assign(data, {
        chatPins: {
            subscribe: () => () => {},
            get: () => pins,
            has: ({ id }: Message) => pinned.some((one) => one.id === id),
            watch: () => () => {},
            failed: () => false,
        },
    });
};

test("a pinned message has its mark, also under another one of the same person", async () => {
    const second = message(2, { sender: clara });
    const { data } = await setup([message(1, { sender: clara }), second], { kind: 2 });
    pinnedIn(data, second);
    await show();
    expect(heads()).toEqual(["Clara Lind"]);
    expect(screen.getAllByTestId("mark-pinned", { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getByLabelText(/^Clara Lind, .*Text 2.*Pinned/)).toBeOnTheScreen();
});

test("the menu of a message that was written through an AI app pins it too", async () => {
    const via = message(1, { sender: clara, metadata: { via: { kind: "oauth", app: "claude" } } });
    const { data } = await setup([via], { kind: 2 });
    pinnedIn(data, via);
    await withSafety(data, {});
    await show();
    expect(
        screen.getByLabelText(/^Clara Lind, .+, via Claude\. Text 1\. Pinned/)
    ).toBeOnTheScreen();
    expect(screen.getByTestId("mark-pinned", { includeHiddenElements: true })).toBeOnTheScreen();
    await openMenu("Text 1");
    expect(choice("Report message")).toBeOnTheScreen();
    await openGroup("More…");
    for (const name of ["Copy link", "Unpin for everyone"]) {
        expect(choice(name)).toBeOnTheScreen();
    }
});

test("in an archived chat a message's link is copied and it is reported, and nothing changes", async () => {
    const made = await setup([message(1, { sender: clara })]);
    pinnedIn(made.data);
    await archive(made);
    await withSafety(made.data, {});
    await show();
    await openMenu("Text 1");
    for (const name of ["Copy", "Copy link", "Report message"]) {
        expect(choice(name)).toBeOnTheScreen();
    }
    for (const name of ["Reply", "Pin for everyone"]) expect(choice(name)).toBeNull();
    await pick("Copy link");
    expect(screen.getByText("Link copied")).toBeOnTheScreen();
});

test("an archived group opens at a linked message, with a blocked person's folded", async () => {
    const made = await setup([
        message(1, { sender: clara }),
        message(2, { sender: clara }),
        message(3, { sender: viktor }),
        message(4, { sender: viktor }),
    ]);
    await archive(made);
    await withSafety(made.data, { blocked: viktorBlocked });
    await render(<ChatScreen id="c1" messageId="m00001" />);
    await settle();
    expect(screen.getByTestId("found", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(heads()).toEqual(["Clara Lind"]);
    expect(screen.queryByText("Text 3")).toBeNull();
    expect(showButton()).toBeOnTheScreen();
    expect(
        screen.getByText("This group is archived. Nobody can write here now.")
    ).toBeOnTheScreen();
});

const withBen = { kind: 1, dmPartner: { userId: "ben", userName: "Ben Okafor" } };
test("an archived direct chat with a blocked person says that it is archived", async () => {
    const made = await setup([message(1, { replyCount: 1 })], { replies: [reply(2)] });
    await archive(made, withBen);
    await withSafety(made.data, { blocked: benBlocked });
    const view = await show();
    const only = () => {
        expect(screen.getByText(/is archived\. Nobody can write here now\.$/)).toBeOnTheScreen();
        expect(screen.queryByText("You blocked Ben Okafor.")).toBeNull();
        expect(screen.queryByLabelText("Message")).toBeNull();
    };
    only();
    await act(async () => view.unmount());
    await showThread();
    only();
    // The messages from before the block stay as they were, also in the thread.
    expect(screen.getByText("Text 2")).toBeOnTheScreen();
});

test("an @ name in a message leads to the person's page", async () => {
    const mention = { type: "mention", props: { userId: "vik", userName: "Viktor Hale" } };
    await setup([message(1, { body: [paragraph(mention)] })]);
    await show();
    await fireEvent.press(screen.getByText("@Viktor Hale"));
    expect(mockRouter.push).toHaveBeenCalledWith("/person/vik?name=Viktor%20Hale");
});

/** The conversation with Genos, as far as a message's menu reaches it. */
const askStandIn = () => ({ get: () => ({ turns: [] }), about: jest.fn(), askAbout: jest.fn() });

test("Ask Genos from a thread's first message asks about the thread", async () => {
    const { data } = await setup([message(1, { replyCount: 1 })], { replies: [reply(2)] });
    const ask = askStandIn();
    Object.assign(data, { ask });
    await showThread();
    await openMenu("Text 1");
    await pick("Ask Genos");
    expect(ask.askAbout).not.toHaveBeenCalled();
    expect(ask.about).toHaveBeenCalledWith({
        kind: "thread",
        chatType: 1,
        chatId: "c1",
        rootId: "m00001",
    });
    expect(mockRouter.push).toHaveBeenLastCalledWith("/ask");
});

test("Ask Genos from any other message names that message, and sends nothing", async () => {
    const { data } = await setup([message(1)]);
    const ask = askStandIn();
    Object.assign(data, { ask });
    await show();
    await openMenu("Text 1");
    await pick("Ask Genos");
    expect(ask.about).not.toHaveBeenCalled();
    expect(ask.askAbout).toHaveBeenCalledWith({
        kind: "message",
        messageId: "m00001",
        label: expect.stringMatching(/^.+ \d/),
    });
});
