import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { AccessibilityInfo, ActionSheetIOS, Linking } from "react-native";

import { AskScreen } from "@/features/ask/ask-screen";
import { useDataState } from "@/features/data/data";
import { type Api, ApiError, createStreams } from "@shared/api";
import { createAsk } from "@shared/ask";

import { askServer } from "./helpers/ask-server";

const mockRouter = { push: jest.fn(), navigate: jest.fn(), setParams: jest.fn() };
jest.mock("expo-router", () => {
    const { Pressable } = jest.requireActual("react-native");
    const Stack = {
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Button: (props: { accessibilityLabel: string; onPress: () => void }) => (
                <Pressable accessibilityRole="button" {...props} />
            ),
        }),
    };
    return {
        Stack,
        Color: {},
        router: {
            push: (path: unknown) => mockRouter.push(path),
            navigate: (path: unknown) => mockRouter.navigate(path),
            setParams: (values: unknown) => mockRouter.setParams(values),
        },
        useIsFocused: () => true,
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = () => screen.getByLabelText("Question");
const text = (words: string) => ({ type: "answer_delta", text: words });
const start = (tool_name: string, step = 1) => ({ type: "tool_call_start", step, tool_name });
const result = (tool_name: string, step = 1) => ({ type: "tool_call_result", step, tool_name });
const task = (id: number, title: string) => ({
    entity_type: "task",
    entity_id: `task:${id}`,
    task_id: id,
    task_display_id: `KSK-${id}`,
    project_id: 1,
    title,
});

interface Opened {
    offline?: boolean;
    get?: jest.Mock;
    put?: jest.Mock;
    post?: jest.Mock;
    session?: string;
}
async function open({
    offline = false,
    get = jest.fn(),
    put = jest.fn(),
    post = jest.fn(),
    session,
}: Opened = {}) {
    const server = askServer();
    const ask = createAsk({
        server: {
            api: { get, put, post } as unknown as Api,
            open: createStreams({
                base: "https://api.example.com",
                open: server.open,
                token: async () => "a",
            }),
        },
        teamId: "team",
        locale: () => "en",
        keepDraft: () => {},
        newId: () => "key",
    });
    const list = { chats: [], offline, asOf: 0, drafts: {}, status: "ready" };
    const chats = { subscribe: () => () => {}, get: () => list };
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data: { ask, chats } } as never);
    await render(<AskScreen session={session} />);
    const send = async (question: string) => {
        await fireEvent.changeText(field(), question);
        await fireEvent.press(button("Send question"));
        await act(server.settle);
        return server.last();
    };
    /** What the server says, drawn. */
    const say = async (...events: Record<string, unknown>[]) => {
        await act(async () => {
            await server.last().take();
            await server.last().say(...events);
            jest.advanceTimersByTime(100);
        });
    };
    return { ask, server, send, say };
}

const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test("a suggestion only fills the field, and nothing is asked before it is sent", async () => {
    const { server } = await open();
    expect(button("Send question")).toBeDisabled();
    await fireEvent.press(button("What needs me today?"));
    expect(field()).toHaveDisplayValue("What needs me today?");
    expect(server.asked).toHaveLength(0);
    await fireEvent.press(button("Send question"));
    await act(server.settle);
    expect(server.asked).toMatchObject([{ body: { query: "What needs me today?" } }]);
    expect(field()).toHaveDisplayValue("");
    expect(screen.queryByText("Ask about your work")).toBeNull();
});

test("the steps before the text, then the text, then its sources", async () => {
    const { send, say } = await open();
    await send("What is open?");
    expect(screen.getByLabelText("You asked: What is open?")).toBeOnTheScreen();
    expect(screen.getByLabelText("Thinking, in progress")).toBeOnTheScreen();
    await say(start("search_knowledge_base"), result("search_knowledge_base"));
    await say(start("fetch_task", 2), result("fetch_task", 2), start("list_tasks", 3));
    expect(screen.getByLabelText("Searching your workspace, done")).toBeOnTheScreen();
    expect(screen.getAllByText("Looking through tasks")).toHaveLength(1);
    expect(screen.getByLabelText("Looking through tasks, in progress")).toBeOnTheScreen();
    expect(screen.queryByText("Thinking")).toBeNull();

    await say(
        result("list_tasks", 3),
        { type: "sources", sources: [task(12, "Print tickets"), task(13, "Not named")] },
        text("One is late: [the tickets](task:12).")
    );
    // What is above the text does not move any more, and the sources wait for the end.
    expect(screen.queryByText("Searching your workspace")).toBeNull();
    expect(screen.queryByText("Sources")).toBeNull();
    await say({ type: "done", session_id: "s1" });
    expect(said).toHaveBeenLastCalledWith("The answer is ready", { queue: true });
    expect(screen.queryByText("Not named")).toBeNull();

    await fireEvent.press(button("Print tickets, Task KSK-12"));
    await fireEvent.press(screen.getByText("the tickets"));
    expect(mockRouter.push).toHaveBeenCalledTimes(2);
    expect(mockRouter.push).toHaveBeenLastCalledWith(expect.stringMatching(/\/task\/12/));

    await fireEvent.press(button("Copy answer"));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("One is late: the tickets.");
    expect(button("Copied")).toBeOnTheScreen();
});

test("many sources are behind one button", async () => {
    const { send, say } = await open();
    await send("All of them");
    const all = [1, 2, 3, 4, 5].map((id) => task(id, `Task ${id}`));
    const names = all.map((one) => `(${one.entity_id})`).join(" ");
    await say({ type: "sources", sources: all }, text(`These ${names}`), { type: "done" });
    expect(screen.queryByText("Task 4")).toBeNull();
    await fireEvent.press(button("Show all 5"));
    expect(screen.getByText("Task 5")).toBeOnTheScreen();
    expect(screen.queryByText("Show all 5")).toBeNull();
});

test("stopped: what came stays, and it can be asked again", async () => {
    const { server, send, say } = await open();
    const asked = await send("Long one");
    await say(text("Three things"));
    await fireEvent.press(button("Stop the answer"));
    expect(asked.closed).toBe(true);
    expect(screen.getByText("Three things")).toBeOnTheScreen();
    expect(screen.getByText("You stopped this answer.")).toBeOnTheScreen();
    expect(said).not.toHaveBeenCalledWith("You stopped this answer.", expect.anything());
    await fireEvent.press(button("Ask again"));
    await act(server.settle);
    expect(server.asked).toHaveLength(2);
    expect(screen.getAllByLabelText("You asked: Long one")).toHaveLength(2);
});

test("a limit of the plan: the question is back, with no word about buying", async () => {
    const { send, server } = await open();
    await send("What is open?");
    await act(() =>
        server.last().take(429, { limit_reached: true, error: "Upgrade to Pro for $10" })
    );
    expect(field()).toHaveDisplayValue("What is open?");
    expect(screen.getByText("Genos can’t answer right now")).toBeOnTheScreen();
    expect(screen.getByText(/Your question is still in the field/)).toBeOnTheScreen();
    expect(screen.queryByText(/upgrade|\$|buy|price|credit pack/i)).toBeNull();
});

test("offline: it can be typed and not sent", async () => {
    await open({ offline: true });
    await fireEvent.changeText(field(), "Later");
    expect(button("Send question")).toBeDisabled();
    expect(screen.getByText("Offline. Your question stays here")).toBeOnTheScreen();
});

test("a change waits: all of it is shown, and one tap allows it", async () => {
    const { server, send, say } = await open();
    await send("Make a task");
    await say({
        type: "tool_call_pending_approval",
        step: 2,
        tool_name: "create_task",
        arguments: {
            title: "Ticket screen",
            project_id: "Kiosk launch",
            due_date: "2099-01-02",
            priority: "High",
            content_text: "In **Danish**",
        },
        undoable: false,
        approval_token: "yes",
        run_id: "run",
    });
    expect(said).toHaveBeenLastCalledWith("Create this task?", { queue: true });
    expect(screen.getByText("Ticket screen")).toBeOnTheScreen();
    expect(screen.getByLabelText("Project: Kiosk launch")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Due date: Fri.*2099$/)).toBeOnTheScreen();
    expect(screen.getByText(/Danish/)).toBeOnTheScreen();
    expect(screen.getByText(/After that, it can’t be undone\.$/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Open on the web" })).toBeNull();
    expect(button("Don’t create")).toBeEnabled();
    await fireEvent.press(button("Create task"));
    await act(server.settle);
    expect(server.last()).toMatchObject({
        path: "/api/v2/agent/decide/",
        body: { decision: "approve", run_id: "run", approval_token: "yes" },
    });
    expect(screen.queryByText("Create this task?")).toBeNull();
});

test("a change waits: what the phone cannot show is allowed on the web", async () => {
    const opened = jest.spyOn(Linking, "openURL").mockResolvedValue();
    const { server, send, say } = await open();
    await send("Make a task");
    await say({
        type: "tool_call_pending_approval",
        step: 2,
        tool_name: "update_tasks_bulk",
        arguments: { updates: [] },
        approval_token: "yes",
        run_id: "run",
    });
    expect(said).toHaveBeenLastCalledWith("Genos wants to change something", { queue: true });
    await fireEvent.press(button("Open on the web"));
    expect(opened).toHaveBeenCalledWith("https://genosai.dev/workspace/genos");
    await fireEvent.press(button("Don’t do it"));
    await act(server.settle);
    expect(server.last()).toMatchObject({
        path: "/api/v2/agent/decide/",
        body: { decision: "reject", run_id: "run", approval_token: "yes" },
    });
    await say(text("Fine, nothing was changed."), { type: "done" });
    expect(screen.queryByText("Genos wants to change something")).toBeNull();
    expect(screen.getByText("Fine, nothing was changed.")).toBeOnTheScreen();
});

test("allowed on the web: the answer is here when the person is back", async () => {
    const opened = jest.spyOn(Linking, "openURL").mockResolvedValue();
    const run = { run_id: "run", query: "Make a task", answer: "Made.", status: "done" };
    const get = jest
        .fn()
        .mockResolvedValueOnce({
            turns: [
                {
                    ...run,
                    status: "awaiting_approval",
                    pending_approval: {
                        step: 1,
                        tool_name: "create_task",
                        arguments: {},
                        approval_token: "yes",
                        run_id: "run",
                    },
                },
            ],
        })
        .mockRejectedValueOnce(new ApiError("offline"))
        .mockResolvedValueOnce({ turns: [run] });
    const { ask } = await open({ get });
    await act(() => ask.open("s 1"));
    await fireEvent.press(button("Open on the web"));
    expect(opened).toHaveBeenCalledWith("https://genosai.dev/workspace/genos?session=s%201");
    await act(() => ask.check());
    expect(button("Open on the web")).toBeOnTheScreen();
    await act(() => ask.check());
    expect(screen.queryByText("Genos wants to change something")).toBeNull();
    expect(screen.getByText("Made.")).toBeOnTheScreen();
    // Nothing waits any more.
    await act(() => ask.check());
    expect(get).toHaveBeenCalledTimes(3);
});

test("a no: Genos works on, and does not say that it makes the change", async () => {
    const { server, send, say } = await open();
    await send("Make a task");
    await say(text("I will make it."), {
        type: "tool_call_pending_approval",
        step: 2,
        tool_name: "create_task",
        arguments: {},
        approval_token: "yes",
        run_id: "run",
    });
    await fireEvent.press(button("Don’t do it"));
    await act(server.settle);
    expect(screen.getByLabelText("Thinking, in progress")).toBeOnTheScreen();
    await say(start("create_task", 2), { ...result("create_task", 2), type: "tool_call_error" });
    expect(screen.queryByText("Making the change")).toBeNull();
    await say(text(" Fine, not made."));
    expect(screen.queryByText("Thinking")).toBeNull();
    // Later it says nothing for a while.
    await act(() => jest.advanceTimersByTime(1500));
    expect(screen.getByText("Thinking")).toBeOnTheScreen();
});

test("a suggestion never replaces the person's own words", async () => {
    await open();
    await fireEvent.press(button("What needs me today?"));
    // Another one is still a free choice.
    await fireEvent.press(button("Who is waiting for me?"));
    expect(field()).toHaveDisplayValue("Who is waiting for me?");
    await fireEvent.changeText(field(), "Who is waiting for me, and why?");
    expect(screen.queryByRole("button", { name: "What needs me today?" })).toBeNull();
});

test("a new conversation starts empty", async () => {
    const { send, say } = await open();
    await send("First");
    await say(text("Yes."), { type: "done", session_id: "s1" });
    await fireEvent.press(button("New conversation"));
    expect(screen.getByText("Ask about your work")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "New conversation" })).toBeNull();
    const { body } = await send("Second");
    expect(body).toMatchObject({ new_conversation: true });
});

test("an earlier conversation comes back, or says why not", async () => {
    const get = jest
        .fn()
        .mockRejectedValueOnce(new ApiError("server"))
        .mockResolvedValueOnce({ turns: [{ query: "Old", answer: "Yes.", status: "done" }] })
        .mockRejectedValueOnce(new ApiError("not-found", 404, true))
        .mockResolvedValueOnce({ turns: [] })
        .mockReturnValueOnce(new Promise(() => {}));
    const { ask, send } = await open({ get });
    await fireEvent.press(button("Earlier questions"));
    expect(mockRouter.push).toHaveBeenCalledWith("/earlier-questions");

    await act(() => ask.open("s1"));
    expect(screen.getByText("Couldn’t open this conversation")).toBeOnTheScreen();
    expect(screen.queryByText("Ask about your work")).toBeNull();
    await fireEvent.press(button("Try again"));
    expect(screen.getByText("Yes.")).toBeOnTheScreen();
    // It was answered long ago.
    expect(said).not.toHaveBeenCalled();
    expect((await send("And now?")).body).toMatchObject({ session_id: "s1", resume: true });

    await act(() => ask.open("s2"));
    expect(screen.getByText("This conversation isn’t available")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

    // The web still waits for its answer.
    await act(() => ask.open("s3"));
    expect(screen.getByText("No answer yet")).toBeOnTheScreen();
    await fireEvent.changeText(field(), "Else");
    expect(button("Send question")).toBeEnabled();
    await fireEvent.press(button("Look again"));
    // Until it is there, a question would not know where to go.
    expect(button("Send question")).toBeDisabled();
});

test.each([
    // The bar has one with the same name.
    ["This conversation has grown too long for the model.", "New conversation", 2],
    ["Something", "Try again", 1],
])("an answer that failed with %s offers %s", async (message, offered, count) => {
    const { send, say } = await open();
    await send("Hard one");
    await say({ type: "error", message });
    expect(screen.getAllByRole("button", { name: offered })).toHaveLength(count);
});

describe("before the first question goes to an AI", () => {
    const held = { error: "Allow AI in the Genos app to use this.", code: "ai_consent_required" };
    const asksFirst = async (put = jest.fn(async () => ({}))) => {
        const screenOf = await open({ put });
        const asked = await screenOf.send("What needs me today?");
        await act(() => asked.take(403, held));
        expect(screen.getByRole("header", { name: "Allow AI in Genos?" })).toBeTruthy();
        expect(field().props.value).toBe("What needs me today?");
        return { ...screenOf, put };
    };

    test("Not now keeps the question and sends nothing", async () => {
        const { server, put } = await asksFirst();
        await fireEvent.press(button("Not now"));
        expect(screen.queryByText("Allow AI in Genos?")).toBeNull();
        expect(field().props.value).toBe("What needs me today?");
        expect(put).not.toHaveBeenCalled();
        expect(server.asked).toHaveLength(1);
    });

    test("Allow saves the yes to this wording and asks the question", async () => {
        const { server, put } = await asksFirst();
        await fireEvent.press(button("Allow"));
        await act(server.settle);
        expect(put).toHaveBeenCalledWith("/api/v2/ai-consent/", {
            agreed: true,
            version: "2026-12-draft-1",
        });
        expect(server.asked).toHaveLength(2);
        expect(server.last().body.query).toBe("What needs me today?");
    });

    test.each<[number, string]>([
        [503, "Your choice wasn’t saved. Try again."],
        [409, "Update Genos to allow AI."],
    ])("a yes that was not saved (%i) says so and asks nothing", async (status, words) => {
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        const put = jest.fn(async () => {
            throw new ApiError("rejected", status);
        });
        const { server } = await asksFirst(put);
        await fireEvent.press(button("Allow"));
        await act(server.settle);
        expect(screen.getByText(words)).toBeTruthy();
        expect(server.asked).toHaveLength(1);
        spy.mockRestore();
    });
});

describe("about a thing, and after the answer", () => {
    const thread = { kind: "thread", chatType: 2, chatId: "c-1", rootId: "m-1" } as const;
    const answered = async (more: Parameters<typeof open>[0] = {}) => {
        const opened = await open(more);
        await opened.send("What is open?");
        await opened.say(text("Three things."), {
            type: "done",
            session_id: "s1",
            run_id: "run-1",
        });
        await act(async () => opened.server.last().end());
        return opened;
    };

    test("a thread stands over the field, with questions about it", async () => {
        const { ask, server } = await open();
        await act(() => ask.about(thread));
        expect(screen.getByText("Ask about these replies")).toBeOnTheScreen();
        await fireEvent.press(button("Summarize these replies"));
        expect(field()).toHaveDisplayValue("Summarize these replies");
        expect(server.asked).toHaveLength(0);
        await fireEvent.press(button("About these replies. Ask about everything"));
        expect(ask.get().about).toBeNull();
    });

    test("an answer is rated, and the thumb says so", async () => {
        const post = jest.fn(async () => ({}));
        await answered({ post });
        await fireEvent.press(button("Good answer"));
        expect(button("Good answer")).toBeSelected();
        expect(button("Needs work")).not.toBeSelected();
        expect(post).toHaveBeenCalledWith("/api/v2/agent/runs/run-1/feedback/", {
            rating: 1,
            comment: "",
        });
    });

    test("a conversation is pinned from the bar", async () => {
        const post = jest.fn(async () => ({}));
        await answered({ post });
        await fireEvent.press(button("Pin conversation"));
        expect(button("Unpin conversation")).toBeOnTheScreen();
        expect(post).toHaveBeenCalledWith("/api/v2/agent/sessions/s1/pin/", {});
    });

    test("a change that was made can be undone", async () => {
        const post = jest.fn(async () => ({ action: "deleted" }));
        const { send, say } = await open({ post });
        await send("Make the task");
        await say(
            start("create_task"),
            {
                ...result("create_task"),
                undo: { step_id: 3, available_until: "2030-01-01T00:00:00Z" },
            },
            text("Made."),
            { type: "done", session_id: "s1", run_id: "run-1" }
        );
        expect(screen.getByText("Created a task")).toBeOnTheScreen();
        await fireEvent.press(button("Undo"));
        expect(screen.getByText("Undone: it was deleted")).toBeOnTheScreen();
        expect(post).toHaveBeenCalledWith("/api/v2/agent/runs/run-1/steps/3/undo/", {});
    });

    test('"#" offers what can be named, and a choice goes with the question', async () => {
        const get = jest.fn(async () => ({
            skills: [{ id: "k1", slug: "catch-up", title: "Catch up" }],
        }));
        const { server, send } = await open({ get });
        await fireEvent.changeText(field(), "/");
        await fireEvent(field(), "selectionChange", {
            nativeEvent: { selection: { start: 1, end: 1 } },
        });
        await act(server.settle);
        await fireEvent.press(button("Run the skill Catch up"));
        expect(field()).toHaveDisplayValue("/catch-up ");
        const asked = await send("/catch-up this week");
        expect(asked.body).toMatchObject({ skill: { id: "k1" } });
    });

    test("a sign written from elsewhere opens its list too", async () => {
        const get = jest.fn(async () => ({
            skills: [{ id: "k1", slug: "catch-up", title: "Catch up" }],
        }));
        const { ask, server } = await open({ get });
        await act(() => ask.write("/"));
        await act(server.settle);
        expect(button("Run the skill Catch up")).toBeOnTheScreen();
    });
});

describe("opened by a notification about an answer (MIP-4155)", () => {
    const turns = [{ run_id: "r1", query: "What is open?", answer: "Two tasks.", status: "done" }];

    it("shows that conversation, and takes the address once", async () => {
        const get = jest.fn(async (path: string) =>
            path.endsWith("/sessions/")
                ? { sessions: [{ session_id: "s9", is_pinned: true }] }
                : { turns }
        );
        await open({ get, session: "s9" });
        await act(async () => {});
        expect(get).toHaveBeenCalledWith(expect.stringContaining("/sessions/s9/"), {
            team_id: "team",
        });
        expect(screen.getByLabelText("You asked: What is open?")).toBeOnTheScreen();
        expect(screen.getByText("Two tasks.")).toBeOnTheScreen();
        expect(button("Unpin conversation")).toBeOnTheScreen();
        expect(mockRouter.setParams).toHaveBeenCalledWith({ session: undefined });
    });

    it("reads the one on the screen again: a later question can be from another device", async () => {
        const get = jest.fn(async () => ({
            turns: [...turns, { ...turns[0], run_id: "r2", query: "What is late?" }],
        }));
        const { send, say } = await open({ get });
        await send("What is open?");
        await say(text("Two tasks."), { type: "done", session_id: "s9" });
        await screen.rerender(<AskScreen session="s9" />);
        await act(async () => {});
        expect(screen.getByLabelText("You asked: What is late?")).toBeOnTheScreen();
    });

    it("leaves an answer alone that still arrives, and reads it when the connection ends", async () => {
        const get = jest.fn(async () => ({ turns }));
        const { ask, server, send, say } = await open({ get });
        await send("What is open?");
        await act(() => server.last().take(200, {}, "s9"));
        await say(text("Two"));
        expect(ask.get().sessionId).toBe("s9");
        await screen.rerender(<AskScreen session="s9" />);
        expect(get).not.toHaveBeenCalled();
        await act(async () => {
            await server.last().drop();
            jest.advanceTimersByTime(100);
        });
        await act(async () => {});
        expect(get).toHaveBeenCalledWith(expect.stringContaining("/sessions/s9/"), {
            team_id: "team",
        });
        expect(screen.getByText("Two tasks.")).toBeOnTheScreen();
    });

    it("asks before it stops another answer that still arrives", async () => {
        const choose = jest
            .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
            .mockImplementation(() => {});
        const get = jest.fn();
        const { send } = await open({ get });
        await send("What is late?");
        await screen.rerender(<AskScreen session="s9" />);
        expect(get).not.toHaveBeenCalled();
        expect(screen.getByLabelText("You asked: What is late?")).toBeOnTheScreen();
        // "Stop"
        await act(async () => choose.mock.calls[0]![1](0));
        expect(get).toHaveBeenCalledTimes(1);
        choose.mockRestore();
    });
});
