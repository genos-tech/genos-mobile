/** The Inbox with its two views, and "Agent work" as a person sees it. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";

import { InboxTab } from "@/features/agent-work/inbox-tab";
import { choices } from "@/features/choices/choices";
import { useDataState } from "@/features/data/data";
import { type Api, ApiError } from "@shared/api";
import { createAgentBoard } from "@shared/agent-board";

import { FakeServer, question, stopInboxes, testInbox } from "./helpers/inbox";

jest.mock("react-native-keyboard-controller", () => {
    const { createElement } = jest.requireActual("react");
    const { ScrollView } = jest.requireActual("react-native");
    return {
        KeyboardAwareScrollView: (props: object) => createElement(ScrollView, props),
    };
});
const mockRouter = { push: jest.fn(), navigate: jest.fn(), setParams: jest.fn() };
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        router: {
            push: (path: string) => mockRouter.push(path),
            navigate: (path: string) => mockRouter.navigate(path),
        },
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        useRouter: () => mockRouter,
        useLocalSearchParams: () => ({}),
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/components/undo", () => ({ offerUndo: jest.fn(), UndoBar: () => null }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

beforeEach(() => {
    jest.clearAllMocks();
    choices.set({ showAll: [] });
});
afterEach(stopInboxes);

/** Until what was started is through. */
const done = async () => {
    for (let turn = 0; turn < 50; turn += 1) await new Promise((next) => setImmediate(next));
};
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const row = (id: number, title: string, over: object = {}) => ({
    task_id: id,
    display_id: `KSK-${id}`,
    title,
    project_id: 1,
    project_name: "Kiosk",
    app: "claude",
    at: ago(2),
    due_date: null,
    updates: [{ kind: "comment", text: `Words of ${id}`, at: ago(2), app: "claude", name: null }],
    ...over,
});
const list = (items: object[]) => ({ items, total: items.length });
const full = () => ({
    connected: true,
    today: "2026-12-24",
    active: list([row(5, "Test the printer")]),
    finished: list([]),
    planned: list([1, 2, 3, 4].map((n) => row(10 + n, `Planned ${n}`, { at: null }))),
    unconfirmed: list([]),
});
const nothing = (connected: boolean) => ({
    connected,
    today: "2026-12-24",
    active: list([]),
    finished: list([]),
    planned: list([]),
    unconfirmed: list([]),
});

async function setup(get: (path: string) => unknown, server = new FakeServer()) {
    const made = await testInbox(server);
    const marks = new Map<string, string>();
    const agents = createAgentBoard({
        store: {
            mark: async (key) => marks.get(key) ?? null,
            setMark: async (key, value) => void marks.set(key, value),
        },
        api: { get: async (path: string) => get(path) } as unknown as Api,
        teamId: "t",
    });
    const none = { chats: [] };
    const chats = { subscribe: () => () => {}, get: () => none };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { inbox: made.inbox, chats, agents },
    } as never);
    await act(() => made.inbox.open());
    await act(() => made.inbox.refresh());
    await render(<InboxTab />);
    await act(done);
    return made;
}

const board =
    (answer: object, answered: object[] = []) =>
    (path: string) =>
        path.startsWith("/api/v2/agent/") ? answer : { questions: [], answered };

const press = async (label: string | RegExp) => {
    await fireEvent.press(screen.getByRole("button", { name: label }));
    await act(done);
};

test("a server without the route leaves the inbox as it was", async () => {
    await setup(() => {
        throw new ApiError("not-found", 404);
    });
    expect(screen.queryByRole("button", { name: "Agent work" })).toBeNull();
});

test("shows what waits, what runs and what was picked up", async () => {
    const server = new FakeServer();
    server.questions = [question(31)];
    await setup(
        board(full(), [
            {
                task_id: 7,
                comment_id: 9,
                question: "Use the blue logo?",
                answer: { choice: "Yes", picked_up: { app: "claude", at: ago(1) } },
            },
        ]),
        server
    );
    await press("Agent work");
    expect(screen.getByText("Which paper width?")).toBeOnTheScreen();
    expect(screen.getByText("Saved: Yes")).toBeOnTheScreen();
    expect(screen.getByText(/^Picked up by Claude/)).toBeOnTheScreen();
    expect(screen.getByText("Test the printer")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Finished, 0" })).toBeDisabled();

    // Four planned: a row that would show one more is that one instead.
    expect(screen.getByText("Planned 4")).toBeOnTheScreen();

    // A tap opens a task's updates, and from there the task.
    await press(/^Test the printer/);
    await press("Open task");
    expect(mockRouter.push).toHaveBeenCalledWith(expect.stringContaining("/task/5"));
});

test("an answer given here says that it is saved", async () => {
    const server = new FakeServer();
    server.questions = [question(31)];
    await setup(board(full()), server);
    await press("Agent work");
    await press("80 mm");
    // Not sent at once: it can be taken back.
    expect(screen.getByRole("button", { name: "Undo" })).toBeOnTheScreen();
    expect(
        await screen.findByText(
            /^Saved: 80 mm\. Your AI app finds it the next time/,
            {},
            { timeout: 20_000 }
        )
    ).toBeOnTheScreen();
}, 30_000);

test("a person without an AI app is told what this is for", async () => {
    const open = jest.spyOn(Linking, "openURL").mockImplementation(async () => {});
    await setup(board(nothing(false)));
    // Without one the Inbox opens as it always did.
    expect(screen.queryByText("See what your AI app works on, without asking")).toBeNull();
    await press("Agent work");
    expect(screen.getByText("See what your AI app works on, without asking")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("link", { name: "Connect your AI" }));
    expect(open).toHaveBeenCalledWith("https://genosai.dev/first-steps");
});

test("opens on Agent work for a person with an AI app, and says when there is nothing", async () => {
    await setup(board(nothing(true)));
    expect(screen.getByText("What your AI apps work on shows up here.")).toBeOnTheScreen();
});

test("a failed read says so, and can be tried again", async () => {
    let works = false;
    let reads = 0;
    await setup((path) => {
        if (!path.startsWith("/api/v2/agent/")) return { answered: [] };
        // The first read says there is such a view, the next one fails.
        reads += 1;
        if (reads > 1 && !works) throw new ApiError("server", 500);
        return nothing(true);
    });
    await press("Agent work");
    works = true;
    await press("Try again");
    expect(screen.getByText("What your AI apps work on shows up here.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("what was chosen holds, whatever the server says", async () => {
    await setup(board(nothing(true)));
    await press("Updates");
    expect(screen.queryByText("What your AI apps work on shows up here.")).toBeNull();
});
