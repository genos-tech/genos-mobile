import {
    act,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
} from "@testing-library/react-native";
import { useUndo } from "@/components/undo";
import * as Clipboard from "expo-clipboard";
import type { ReactNode } from "react";
import { ActionSheetIOS, Alert, Linking, Text } from "react-native";

import { choices } from "@/features/choices/choices";
import { type DataState, retryData, useDataState } from "@/features/data/data";
import { ProjectScreen } from "@/features/tasks/project-screen";
import { currentPick } from "@/features/pick/pick";
import { setWaitingComments } from "@/features/push/waiting-comments";
import { TaskScreen } from "@/features/tasks/task-screen";
import { TasksScreen } from "@/features/tasks/tasks-screen";
import { WhoScreen } from "@/features/emoji/who-screen";
import { attachToTask } from "@/features/tasks/attach";
import { pickedInUse } from "@/platform/pick";
import { TaskRemindScreen } from "@/features/tasks/task-remind-screen";
import { HistoryScreen } from "@/features/tasks/history-screen";
import { useFolds } from "@/features/tasks/use-folds";
import { ASK_AGAIN_MS } from "@/features/tasks/use-description";
import { ApiError } from "@shared/api";

import { title } from "./helpers/task-bars";
import { chooseFrom, menuChoices, subChoices } from "./helpers/menu";
import { picks } from "./helpers/picks";
import { swipe } from "./helpers/swipes";
import { testCapture as captureOf } from "./helpers/capture";
import { nodeDatabase } from "./helpers/node-database";
import { safetyOf } from "./helpers/safety";
import { comment, FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";

const mockPush = jest.fn();
const mockBack = jest.fn();
/** Whether the screen is the one that people see. */
const mockFront = { now: true };
jest.mock("expo-crypto", () => {
    let made = 0;
    return { randomUUID: () => `id-${(made += 1)}` };
});
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        router: {
            push: (path: string) => mockPush(path),
            navigate: (path: string) => mockPush(path),
        },
        useRouter: () => ({ push: mockPush, back: mockBack }),
        useLocalSearchParams: () => ({}),
        useIsFocused: () => mockFront.now,
        useFocusEffect: (effect: () => void) => {
            const front = mockFront.now;
            useEffect(() => (front ? effect() : undefined), [effect, front]);
        },
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);
jest.mock("@react-native-community/datetimepicker", () => {
    const { View } = jest.requireActual("react-native");
    return { __esModule: true, default: (props: object) => <View {...props} /> };
});
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
jest.mock("@/features/capture/use-capture", () => ({
    useCapture: () => null,
    useCaptureActions: () => null,
}));

jest.mock("@/features/tasks/attach", () => ({ attachToTask: jest.fn(async () => {}) }));
jest.mock("@/platform/pick", () => ({
    ...jest.requireActual("@/platform/pick"),
    pickFiles: async () => [{ uri: "file:///a.pdf", name: "a.pdf", mime: "application/pdf" }],
    discard: () => {},
}));

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
    mockFront.now = true;
    stopTasks();
    choices.close();
    jest.useRealTimers();
});

/** As much of the chats as keeps what is typed. */
function typed(drafts: Record<string, string> = {}) {
    let list = { drafts, chats: [], offline: false };
    const listeners = new Set<() => void>();
    return {
        get: () => list,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        saveDraft: jest.fn(async (key: string, text: string) => {
            list = { ...list, drafts: { ...list.drafts, [key]: text } };
            listeners.forEach((listener) => listener());
        }),
    };
}

async function show(server: FakeTaskServer, what: ReactNode, chats = typed(), more: object = {}) {
    const made = await testTasks(server);
    // The tab opens on the part that was used last.
    // Every field is in "All details", which is closed until it is opened.
    choices.set({ part: "mine", taskDetails: true });
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            tasks: made.tasks,
            todos: null,
            store: { mark: async () => null, setMark: async () => {} },
            files: null,
            outgoing: null,
            chats,
            ...more,
        },
    } as unknown as DataState);
    await render(<>{what}</>);
    return { ...made, chats };
}

const day = (from: number) => {
    const at = new Date(Date.now() + from * 86_400_000);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};
const headers = () => screen.getAllByRole("header").map((one) => one.props.accessibilityLabel);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const type = (text: string) => fireEvent.changeText(screen.getByLabelText("Search tasks"), text);

function full() {
    const server = new FakeTaskServer();
    server.tasks = [
        task(1, {
            title: "Order printer paper",
            dueDate: day(-2),
            priority: "High",
            status: "WIP",
            effortLevel: "Low",
        }),
        task(2, { title: "Print tickets", dueDate: day(0) }),
        task(3, { title: "Label the keys", projectId: 2, priority: null }),
        task(4, { title: "Old paper", status: "Closed", assigneeId: "ben", assigneeName: "Ben" }),
        task(5, { title: "Paper for guests", assigneeId: "ben", assigneeName: "Ben" }),
        task(6, { title: "Cut the paper", parentTaskId: 5, status: "Blocked" }),
    ];
    return server;
}

/** A row with a menu is read as one button, and what is in it is hidden under that one. */
const hidden = { includeHiddenElements: true };
interface Choice {
    title: string;
    chosen?: boolean;
}

const bodies = (server: FakeTaskServer) => server.written.map(({ body }) => body);

describe("the tab", () => {
    test("my tasks by day, each with one name that says it all", async () => {
        await show(full(), <TasksScreen />);
        await screen.findByText("Print tickets");
        expect(headers()).toEqual(["Late, 1", "Today, 1", "No due date, 2"]);
        expect(
            button(
                "Order printer paper. In progress. KSK-1. Due 2 days late. Priority High. Kiosk launch"
            )
        ).toBeOnTheScreen();
        expect(button("Label the keys. Open. KSK-3. Front desk")).toBeOnTheScreen();
        await fireEvent.press(button(/^Print tickets/));
        expect(mockPush).toHaveBeenCalledWith("/task/2");
    });

    test("a swipe closes a task, which can be taken back, or asks for its day", async () => {
        const server = full();
        const Line = () => {
            const done = useUndo();
            return done && <Text onPress={done.undo ?? undefined}>{`${done.text}. Undo`}</Text>;
        };
        await show(
            server,
            <>
                <TasksScreen />
                <Line />
            </>
        );
        await screen.findByText("Print tickets");
        await swipe(0, 20, 700);
        await fireEvent.press(await screen.findByText("Done: Order printer paper. Undo"));
        expect(await screen.findByText("Order printer paper")).toBeOnTheScreen();
        expect(screen.queryByText("Done: Order printer paper. Undo")).toBeNull();
        expect(bodies(server)).toEqual([
            { task_id: 1, status: "Closed" },
            { task_id: 1, status: "WIP" },
        ]);
        const asked = picks(mockPush, "2027-01-05");
        await fireEvent(button(/^Print tickets/), "accessibilityAction", {
            nativeEvent: { actionName: "due" },
        });
        expect(asked).toMatchObject([{ title: "Due date", ticked: [day(0)] }]);
        await waitFor(() =>
            expect(bodies(server).at(-1)).toEqual({ task_id: 2, due_date: "2027-01-05" })
        );
    });

    test("taken back to a status the project does not have any more, it gets the plain one", async () => {
        const server = full();
        Object.assign(server.tasks[0]!, { customStatusId: 9 });
        server.off = 9;
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        await swipe(0, 20, 700);
        await fireEvent.press(await screen.findByText("Undo"));
        await waitFor(() => expect(server.find(1)!.status).toBe("WIP"));
        expect(await screen.findByText("Order printer paper")).toBeOnTheScreen();
        expect(alert).not.toHaveBeenCalled();
    });

    test("a milestone is not closed with a swipe", async () => {
        const server = full();
        server.tasks[0]!.isMilestone = true;
        await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        const names = (name: RegExp) =>
            button(name).props.accessibilityActions.map((one: { name: string }) => one.name);
        expect(names(/^Order printer paper/)).toEqual(["peek", "due"]);
        expect(names(/^Print tickets/)).toEqual(["peek", "close", "due"]);
    });

    test("the filter shows what it does, and one tap takes it back", async () => {
        await show(full(), <TasksScreen />);
        await screen.findByText("Print tickets");
        // Nothing finished is among one's own tasks here, so there is no such choice.
        expect(screen.queryByRole("menuitem", { name: "Closed" })).toBeNull();
        await fireEvent.press(screen.getByRole("menuitem", { name: "Blocked" }));
        expect(screen.queryByText("Print tickets")).toBeNull();
        expect(screen.getByText("Cut the paper")).toBeOnTheScreen();
        expect(button("Filter, Blocked")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("menuitem", { name: "Pending" }));
        expect(screen.getByText("No tasks here")).toBeOnTheScreen();
        await fireEvent.press(button("Pending. Show all open tasks again"));
        expect(screen.getByText("Print tickets")).toBeOnTheScreen();
    });

    test("the projects, by name", async () => {
        await show(full(), <TasksScreen />);
        await fireEvent.press(button("Projects"));
        await screen.findByText("Front desk");
        await fireEvent.press(button("Kiosk launch"));
        expect(mockPush).toHaveBeenCalledWith("/project/1");
    });

    test("nothing to do is not the same as nothing loaded", async () => {
        const server = new FakeTaskServer();
        server.up = false;
        await show(server, <TasksScreen />);
        expect(await screen.findByText("Couldn’t load the tasks")).toBeOnTheScreen();
        server.up = true;
        await fireEvent.press(button("Try again"));
        expect(await screen.findByText("Nothing to do")).toBeOnTheScreen();
    });

    test("when the device's data could not be opened, that is tried again", async () => {
        jest.mocked(useDataState).mockReturnValue({ status: "failed" } as DataState);
        await render(<TasksScreen />);
        await fireEvent.press(button("Try again"));
        expect(retryData).toHaveBeenCalled();
    });
});

describe("a project", () => {
    test("its top tasks by status, with how many are under each", async () => {
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        expect(title.now).toBe("Kiosk launch");
        expect(headers()).toEqual(["Open, 2", "In progress, 1"]);
        expect(
            button("Paper for guests. Open. KSK-5. Priority Normal. Ben. 1 sub-task")
        ).toBeOnTheScreen();
        expect(screen.queryByText("Cut the paper")).toBeNull();
    });

    test("each project keeps its filter, and the one looked at is the next task's", async () => {
        choices.set({ projectFilters: { p1: "mine", p2: "Closed" } });
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        expect(headers()).toEqual(["Open, 1", "In progress, 1", "Blocked, 1"]);
        expect(choices.get().project).toBe(1);
        await fireEvent.press(screen.getByRole("menuitem", { name: "All open" }));
        expect(choices.get().projectFilters).toEqual({ p2: "Closed" });
    });

    test("the filter is in the menu, and in the bar only while it is on", async () => {
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        expect(screen.queryByRole("button", { name: /^Filter/ })).toBeNull();
        await fireEvent.press(screen.getByRole("menuitem", { name: "Blocked" }));
        expect(button("Filter, Blocked")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("menuitem", { name: "All open" }));
        expect(screen.queryByRole("button", { name: /^Filter/ })).toBeNull();
    });

    test("a filter looks at every level", async () => {
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        await fireEvent.press(screen.getByRole("menuitem", { name: "Assigned to me" }));
        expect(headers()).toEqual(["Open, 1", "In progress, 1", "Blocked, 1"]);
        expect(screen.queryByText("Paper for guests")).toBeNull();
    });

    test("finished tasks are fetched when they are asked for", async () => {
        const server = full();
        server.tasks.push(task(7, { title: "Not done after all", status: "Rejected" }));
        await show(server, <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        await fireEvent.press(screen.getByRole("menuitem", { name: "Closed" }));
        expect(await screen.findByText("Old paper")).toBeOnTheScreen();
        expect(screen.getByText("Not done after all")).toBeOnTheScreen();
        expect(screen.queryByText("Print tickets")).toBeNull();
    });

    test("one that is opened again leaves the finished ones, and comes back if it was not saved", async () => {
        const server = full();
        server.tasks.push(task(7, { title: "Not done after all", status: "Rejected" }));
        await show(server, <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        await fireEvent.press(screen.getByRole("menuitem", { name: "Closed" }));
        await screen.findByText("Old paper");
        const reopen = () =>
            fireEvent(button(/^Old paper/), "accessibilityAction", {
                nativeEvent: { actionName: "reopen" },
            });
        jest.spyOn(Alert, "alert").mockImplementation(() => {});
        server.refuse.set("write /api/v2/task/", new ApiError("forbidden", 403, true));
        await reopen();
        await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
        expect(await screen.findByText("Old paper")).toBeOnTheScreen();
        server.refuse.clear();
        await reopen();
        await waitFor(() => expect(screen.queryByText("Old paper")).toBeNull());
        expect(screen.getByText("Not done after all")).toBeOnTheScreen();
    });

    test("a search with a filter keeps both", async () => {
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        await type("paper");
        expect(await screen.findByText("Old paper")).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole("menuitem", { name: "Assigned to me" }));
        expect(await screen.findByText("Cut the paper")).toBeOnTheScreen();
        expect(screen.queryByText("Old paper")).toBeNull();
    });

    test("one the person is no longer in says so", async () => {
        const server = full();
        server.refuse.set("getProjectTasks/", new ApiError("forbidden", 403, true));
        await show(server, <ProjectScreen id={1} />);
        expect(await screen.findByText("This project isn’t available")).toBeOnTheScreen();
    });
});

describe("one task", () => {
    const detailed = () => {
        const server = full();
        server.comments["5"] = [comment(31), comment(32, { senderName: "Mika" })];
        server.details["5"] = {
            card: { milestone: { taskId: 90, displayId: "KSK-90", title: "Opening day" } },
            task: { links: [{ id: 1, url: "https://example.com/a", title: "Pictures" }] },
        };
        return server;
    };

    test.each([false, true])(
        "with report and block %s, a comment of a blocked person is folded",
        async (on) => {
            const server = detailed();
            server.comments["5"] = [
                comment(31),
                comment(32, { senderId: "ben", senderName: "Ben Okafor" }),
            ];
            const made = await testTasks(server);
            const { safety } = await safetyOf({ on, blocked: [["clara", "Clara Jensen"]] });
            jest.mocked(useDataState).mockReturnValue({
                status: "ready",
                data: { tasks: made.tasks, files: null, outgoing: null, chats: typed(), safety },
            } as unknown as DataState);
            await render(<TaskScreen id="5" />);
            expect(await screen.findByText("Comment 32")).toBeOnTheScreen();
            expect(screen.queryByText("Comment 31") === null).toBe(on);
            expect(screen.queryByText("Comment from Clara Jensen", hidden) === null).toBe(!on);
            // The other comment is by somebody who is not blocked: it can be reported, from the
            // one menu that it has.
            const others = () => menuChoices("Options for Ben Okafor’s comment");
            expect(others().at(-1) === "Report comment").toBe(on);
            if (on) {
                // Folded: nothing can be done with it until it is shown.
                const theirs = "Options for Clara Jensen’s comment";
                expect(screen.queryByLabelText(theirs, hidden)).toBeNull();
                await fireEvent.press(
                    screen.getByRole("button", { name: "Comment from Clara Jensen. Show" })
                );
                expect(screen.getByText("Comment 31")).toBeOnTheScreen();
                expect(menuChoices(theirs).at(-1)).toBe("Report comment");
            }
            safety.stop();
        }
    );

    test("a comment that Genos wrote has its name and its mark, and is nobody's page", async () => {
        const server = detailed();
        server.comments["5"] = [comment(31), comment(32, { senderId: null, senderName: null })];
        await show(server, <TaskScreen id="5" />);
        expect(await screen.findByText("Comment 32")).toBeOnTheScreen();
        expect(screen.getByText("Genos")).toBeOnTheScreen();
        expect(screen.getAllByTestId("genos-mark", hidden)).toHaveLength(1);
        expect(menuChoices("Options for Genos’s comment")).not.toContain("Report comment");
    });

    test("a blocked person's comment that arrives while the task is open is folded", async () => {
        const server = detailed();
        const made = await testTasks(server);
        const { safety } = await safetyOf({ blocked: [["ben", "Ben Okafor"]] });
        jest.mocked(useDataState).mockReturnValue({
            status: "ready",
            data: { tasks: made.tasks, files: null, outgoing: null, chats: typed(), safety },
        } as unknown as DataState);
        await render(<TaskScreen id="5" />);
        expect(await screen.findByText("Comment 32")).toBeOnTheScreen();
        server.comments["5"]!.push(comment(33, { senderId: "ben", senderName: "Ben Okafor" }));
        await act(async () => {
            made.tasks.onEvent("task.comment_changed", { taskId: 5 });
        });
        expect(await screen.findByText("Comment from Ben Okafor", hidden)).toBeOnTheScreen();
        expect(screen.queryByText("Comment 33")).toBeNull();
        safety.stop();
    });

    test.each([
        ["shown by hand", undefined],
        ["reached by a link", "1"],
    ])(
        "an older comment of a blocked person, %s, is folded or opened",
        async (_how, commentId) => {
            const server = detailed();
            server.comments["5"] = Array.from({ length: 8 }, (_, i) =>
                i ? comment(i + 1) : comment(1, { senderId: "ben", senderName: "Ben Okafor" })
            );
            const made = await testTasks(server);
            const { safety } = await safetyOf({ blocked: [["ben", "Ben Okafor"]] });
            jest.mocked(useDataState).mockReturnValue({
                status: "ready",
                data: { tasks: made.tasks, files: null, outgoing: null, chats: typed(), safety },
            } as unknown as DataState);
            await render(<TaskScreen id="5" commentId={commentId} />);
            // The page opens at the newest one, or at the one of the link.
            const first = commentId ? "Comment 1" : "Comment 8";
            expect(await screen.findByText(first)).toBeOnTheScreen();
            if (!commentId) {
                // Behind the row of the older ones, and nothing of it is drawn.
                expect(screen.queryByText("Comment from Ben Okafor", hidden)).toBeNull();
                await fireEvent.press(screen.getByRole("button", { name: /earlier.*Show$/ }));
                expect(screen.queryByText("Comment 1")).toBeNull();
                await fireEvent.press(
                    screen.getByRole("button", { name: "Comment from Ben Okafor. Show" })
                );
            }
            expect(screen.getByText("Comment 1")).toBeOnTheScreen();
            safety.stop();
        }
    );

    test("everything about it", async () => {
        await show(detailed(), <TaskScreen id="5" />);
        expect(await screen.findByText("Paper for guests")).toBeOnTheScreen();
        expect(title.now).toBe("KSK-5");
        for (const name of [
            "Assignee, Ben",
            "Due date, No due date",
            "Priority, Normal",
            "Sub-tasks, 0/1",
            "Comments, 2",
        ]) {
            expect(screen.getByLabelText(name, hidden)).toBeOnTheScreen();
        }
        expect(screen.getByText("What it is about")).toBeOnTheScreen();
        expect(screen.getByText("Comment 32")).toBeOnTheScreen();
    });

    test("what it names opens", async () => {
        const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
        await show(detailed(), <TaskScreen id="5" />);
        await screen.findByText("Paper for guests");
        await chooseFrom("Milestone", "Open “Opening day”");
        await fireEvent.press(button("Project, Kiosk launch"));
        await fireEvent.press(button(/^Cut the paper/));
        expect(mockPush.mock.calls.flat()).toEqual(["/task/90", "/project/1", "/task/6"]);
        await fireEvent.press(button("Pictures"));
        expect(openURL).toHaveBeenLastCalledWith("https://example.com/a");
    });

    test("a sub-task closed with a swipe can be taken back right there", async () => {
        const server = detailed();
        await show(server, <TaskScreen id="5" />);
        await screen.findByText("Paper for guests");
        await fireEvent(button(/^Cut the paper/), "accessibilityAction", {
            nativeEvent: { actionName: "close" },
        });
        expect(await screen.findByText("Done: Cut the paper")).toBeOnTheScreen();
        await fireEvent.press(button("Undo"));
        await waitFor(() => expect(server.find(6)!.status).toBe("Blocked"));
    });

    test("its link is copied, and the title says so for a moment", async () => {
        await show(detailed(), <TaskScreen id="5" />);
        await screen.findByText("Paper for guests");
        await fireEvent.press(screen.getByRole("menuitem", { name: "Copy link" }));
        expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
            "https://genosai.dev/workspace/tasks/project/1/task/5"
        );
        expect(title.now).toBe("Link copied");
    });

    test("one that is gone says so", async () => {
        await show(full(), <TaskScreen id="999" />);
        expect(await screen.findByText("This task isn’t available")).toBeOnTheScreen();
    });

    test("without comments it says so", async () => {
        await show(full(), <TaskScreen id="1" />);
        expect(await screen.findByText("No comments yet")).toBeOnTheScreen();
    });
});

describe("what a task leaves out until it is asked for", () => {
    const under = (server: FakeTaskServer, ...statuses: string[]) =>
        server.tasks.push(
            ...statuses.map((status, index) =>
                task(20 + index, { title: `${status} part`, parentTaskId: 1, status })
            )
        );
    const talk = (server: FakeTaskServer, count: number) => {
        server.comments["1"] = Array.from({ length: count }, (_, index) => comment(31 + index));
    };
    const shown = () =>
        screen.queryAllByText(/^Comment \d+$/).map((one) => Number(one.props.children.slice(8)));
    const from = (first: number, last: number) =>
        Array.from({ length: last - first + 1 }, (_, index) => first + index);

    test("finished tasks under it are counted, shown with a tap and hidden with another", async () => {
        const server = full();
        under(server, "Closed", "Open", "Rejected");
        await show(server, <TaskScreen id="1" />);
        expect(await screen.findByText("Open part")).toBeOnTheScreen();
        expect(screen.queryByText("Closed part")).toBeNull();
        expect(screen.queryByText("Rejected part")).toBeNull();
        expect(screen.getByLabelText("Sub-tasks, 1/3", hidden)).toBeOnTheScreen();
        await fireEvent.press(button("2 closed tasks. Show"));
        expect(screen.getByText("Closed part")).toBeOnTheScreen();
        expect(screen.getByText("Rejected part")).toBeOnTheScreen();
        await fireEvent.press(button("2 closed tasks. Hide"));
        expect(screen.queryByText("Closed part")).toBeNull();
    });

    test("when all are finished it says so, with the same row", async () => {
        const server = full();
        under(server, "Closed");
        await show(server, <TaskScreen id="1" />);
        // The row of the finished ones says it: nothing says it a second time.
        await screen.findByText("1 closed task");
        expect(screen.queryByText("No open tasks")).toBeNull();
        await fireEvent.press(button("1 closed task. Show"));
        expect(screen.getByText("Closed part")).toBeOnTheScreen();
        expect(screen.queryByText("No open tasks")).toBeNull();
    });

    test("both open without a connection, from what is on the device", async () => {
        const server = full();
        under(server, "Closed");
        talk(server, 4);
        const { tasks } = await show(server, <TaskScreen id="1" />);
        await screen.findByText("1 closed task");
        server.up = false;
        await act(async () => tasks.onOffline());
        await fireEvent.press(button("1 closed task. Show"));
        await fireEvent.press(button("1 earlier comment. Show"));
        expect(screen.getByText("Closed part")).toBeOnTheScreen();
        expect(screen.getByText("Comment 31")).toBeOnTheScreen();
    });

    test("with nothing left out there is no row", async () => {
        const server = full();
        under(server, "Open");
        talk(server, 3);
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Open part");
        // The line for the empty fields is there all the same.
        expect(
            screen.queryByRole("button", { name: /(finished|earlier).*(Show|Hide)$/ })
        ).toBeNull();
        expect(shown()).toEqual(from(31, 33));
    });

    // The list draws only its first rows here, so these have few comments. More of them are
    // counted below, without the list.
    test("only the newest comments, and the others with a tap", async () => {
        const server = full();
        talk(server, 7);
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Comment 35");
        expect(shown()).toEqual(from(35, 37));
        expect(screen.getByLabelText("Comments, 7", hidden)).toBeOnTheScreen();
        await fireEvent.press(button("4 earlier comments. Show"));
        expect(shown()).toEqual(from(31, 37));
        await fireEvent.press(button("4 earlier comments. Hide"));
        expect(shown()).toEqual(from(35, 37));
    });

    test("a link to an older comment shows the earlier ones", async () => {
        const server = full();
        talk(server, 7);
        await show(server, <TaskScreen id="1" commentId="32" />);
        await screen.findByText("Comment 32");
        expect(shown()).toEqual(from(31, 37));
        expect(button("4 earlier comments. Hide")).toBeOnTheScreen();
    });

    test("a link to a newer comment leaves the others out", async () => {
        const server = full();
        talk(server, 7);
        await show(server, <TaskScreen id="1" commentId="36" />);
        await screen.findByText("Comment 36");
        expect(shown()).toEqual(from(35, 37));
    });

    const comments = (count: number) =>
        Array.from({ length: count }, (_, index) => ({
            id: 31 + index,
            by: { userId: "clara", name: "Clara" },
            body: [],
            at: 0,
        }));

    test("new comments are added below the shown ones, which stay, up to ten", async () => {
        const { result, rerender } = await renderHook(
            ({ count }: { count: number }) => useFolds([], comments(count), undefined),
            { initialProps: { count: 7 } }
        );
        expect(result.current.older).toBe(4);
        await rerender({ count: 8 });
        expect(result.current.older).toBe(4);
        await rerender({ count: 20 });
        expect(result.current.older).toBe(10);
    });

    test("one that was opened by a link can be hidden again", async () => {
        const { result } = await renderHook(() => useFolds([], comments(12), "32"));
        expect(result.current).toMatchObject({ older: 9, earlier: true });
        await act(async () => result.current.toggleEarlier());
        expect(result.current.earlier).toBe(false);
    });
});

describe("the description", () => {
    const edit = () => button("Edit description");

    test("its button opens the editor, for a task and for a milestone", async () => {
        const server = full();
        server.tasks.push(task(10, { title: "Opening day", isMilestone: true, milestoneId: 5 }));
        server.details["10"] = { card: { kind: "milestone" } };
        await show(server, <TaskScreen id="10" />);
        expect(await screen.findByRole("header", { name: "Description" })).toBeOnTheScreen();
        await fireEvent.press(edit());
        expect(mockPush).toHaveBeenCalledWith("/task/10/description?projectId=1");
    });

    test("back from the editor the task is asked for, and once more a little later", async () => {
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("What it is about");
        const asked = () => server.asked("/api/v3/tasks/cards/").length;
        jest.useFakeTimers();
        const show_ = async (front: boolean) => {
            mockFront.now = front;
            await screen.rerender(<TaskScreen id="1" />);
        };
        await fireEvent.press(edit());
        await show_(false);
        const before = asked();
        await show_(true);
        await act(async () => void (await jest.advanceTimersByTimeAsync(100)));
        expect(asked()).toBe(before + 1);
        await act(async () => void (await jest.advanceTimersByTimeAsync(ASK_AGAIN_MS)));
        expect(asked()).toBe(before + 2);
        // Another return, with no editor before it, asks once.
        await show_(false);
        await show_(true);
        await act(async () => void (await jest.advanceTimersByTimeAsync(ASK_AGAIN_MS * 2)));
        expect(asked()).toBe(before + 3);
    });

    test("without a connection the editor does not open, and it says why", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const { tasks } = await show(full(), <TaskScreen id="1" />);
        await screen.findByText("What it is about");
        await act(async () => tasks.onOffline());
        await fireEvent.press(edit());
        expect(alert).toHaveBeenCalledWith(
            "You’re offline",
            "Editing the description needs a connection."
        );
        expect(mockPush).not.toHaveBeenCalled();
    });
});

describe("changing a task", () => {
    const said = () => jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const open = async (server = full(), id = "1") => {
        const made = await show(server, <TaskScreen id={id} />);
        await screen.findByText("What it is about");
        return { server, ...made };
    };
    test("status and priority are chosen from a menu, the person from a sheet", async () => {
        const asked = picks(mockPush, "Clara Jensen");
        const { server } = await open();
        const ticked = (label: string) =>
            (screen.getByLabelText(label, hidden).props.groups as Choice[][])
                .flat()
                .flatMap((choice) => (choice.chosen ? choice.title : []));
        expect(menuChoices("Status")).toEqual([
            "Open",
            "In progress",
            "Blocked",
            "Pending",
            "Closed",
            "Rejected",
        ]);
        expect(ticked("Status")).toEqual(["In progress"]);
        expect(menuChoices("Priority")).toEqual(["Minimal", "Low", "Normal", "High", "Critical"]);
        expect(menuChoices("Effort")).toEqual(["Minimal", "Low", "Moderate", "High", "Extensive"]);
        expect(ticked("Priority")).toEqual(["High"]);
        // What is set already is not written again.
        await chooseFrom("Priority", "High");
        expect(server.written).toEqual([]);

        await chooseFrom("Status", "Pending");
        expect(await screen.findByLabelText("Status, Pending", hidden)).toBeOnTheScreen();
        await chooseFrom("Priority", "Low");
        expect(await screen.findByLabelText("Priority, Low", hidden)).toBeOnTheScreen();
        await fireEvent.press(button("Assignee, Mika"));
        expect(
            await screen.findByRole("button", { name: "Assignee, Clara Jensen" })
        ).toBeOnTheScreen();
        // "Me" is the person themself.
        expect(asked).toEqual([
            { title: "Assignee", names: ["Me", "Ben", "Clara Jensen"], ticked: ["Me"] },
        ]);
        expect(bodies(server)).toEqual([
            { task_id: 1, status: "Pending" },
            { task_id: 1, priority: "Low" },
            { task_id: 1, assignee: "clara" },
        ]);
    });

    test("the due date is asked for in its sheet, with the day that is set", async () => {
        // A day near today is said with its name ("Tomorrow"), so the clock stands still. Only
        // the clock: the timers of the screen run as always.
        jest.useFakeTimers({
            now: new Date("2026-12-01T12:00:00Z"),
            doNotFake: [
                "setTimeout",
                "clearTimeout",
                "setInterval",
                "clearInterval",
                "setImmediate",
                "clearImmediate",
                "nextTick",
                "queueMicrotask",
                "requestAnimationFrame",
                "cancelAnimationFrame",
                "requestIdleCallback",
                "cancelIdleCallback",
            ],
        });
        const asked = picks(mockPush, "2027-01-05", "No due date");
        const { server } = await open();
        await fireEvent.press(button(/^Due date/));
        // The clock of the tests is in another place than their words for a day.
        await fireEvent.press(await screen.findByRole("button", { name: /^Due date, Jan [45]$/ }));
        expect(
            await screen.findByRole("button", { name: "Due date, No due date" })
        ).toBeOnTheScreen();
        expect(asked[1]).toMatchObject({ title: "Due date", ticked: ["2027-01-05"] });
        expect(bodies(server)).toEqual([
            { task_id: 1, due_date: "2027-01-05" },
            { task_id: 1, due_date: null },
        ]);
    });

    test("the people do not come up over another screen", async () => {
        const asked = picks(mockPush, "Ben");
        const server = full();
        await open(server);
        let release = () => {};
        server.gate = new Promise((resolve) => (release = resolve));
        await fireEvent.press(button("Assignee, Mika"));
        mockFront.now = false;
        await screen.rerender(<TaskScreen id="1" />);
        await act(async () => release());
        await act(async () => new Promise((done) => setTimeout(done, 10)));
        expect(asked).toEqual([]);
    });

    test("effort is chosen from its own menu", async () => {
        const { server } = await open();
        expect(menuChoices("Effort")).toEqual(["Minimal", "Low", "Moderate", "High", "Extensive"]);
        await chooseFrom("Effort", "Extensive");
        expect(await screen.findByLabelText("Effort, Extensive", hidden)).toBeOnTheScreen();
        expect(bodies(server)).toEqual([{ task_id: 1, effort_level: "Extensive" }]);
    });

    test("where effort is not used it has no row, and the menu of the page sets it", async () => {
        const server = full();
        delete server.tasks[0]!.effortLevel;
        const asked = picks(mockPush, "High");
        await open(server);
        expect(screen.queryByLabelText(/^Effort,/, hidden)).toBeNull();
        await fireEvent.press(screen.getByRole("menuitem", { name: "Effort" }));
        expect(asked).toHaveLength(1);
        // Once set, the row is there.
        expect(await screen.findByLabelText("Effort, High", hidden)).toBeOnTheScreen();
        expect(bodies(server)).toEqual([{ task_id: 1, effort_level: "High" }]);
    });

    test("a project that uses effort shows it on a task without one", async () => {
        const server = full();
        delete server.tasks[0]!.effortLevel;
        server.tasks[1]!.effortLevel = "High";
        const made = await testTasks(server);
        await made.tasks.refresh("project:1");
        expect(await made.tasks.usesEffort(1)).toBe(true);
        expect(await made.tasks.usesEffort(2)).toBe(false);
    });

    test("a no is said, and the row shows what it was", async () => {
        const alert = said();
        const server = full();
        server.refuse.set("write /api/v2/task/", new ApiError("forbidden", 403, true));
        await open(server);
        await chooseFrom("Priority", "Low");
        expect(alert).toHaveBeenCalledWith(
            "Not changed",
            "You can’t change this here. The task is as it was."
        );
        expect(screen.getByLabelText("Priority, High", hidden)).toBeOnTheScreen();
    });

    test("without a connection it says so before anything is chosen", async () => {
        const alert = said();
        const asked = picks(mockPush);
        const { tasks } = await open();
        await act(async () => tasks.onOffline());
        for (const name of [/^Status/, /^Priority/, /^Effort/, /^Assignee/, /^Due date/]) {
            await fireEvent.press(button(name));
        }
        expect(alert).toHaveBeenCalledTimes(5);
        expect(asked).toEqual([]);
    });

    /** A milestone with these on it, as its card says. */
    const milestoneOf = (names: string[], collaborators: string[] = []) => {
        const server = full();
        const person = (userName: string) => ({ userId: userName.toLowerCase(), userName });
        server.tasks.push(
            task(10, {
                title: "Opening day",
                isMilestone: true,
                milestoneId: 5,
                collaborators: collaborators.map(person),
            })
        );
        server.details["10"] = {
            card: {
                milestoneId: 5,
                assignees: names.map(person),
                assigneeCount: names.length,
            },
        };
        return server;
    };
    const ticked = () =>
        currentPick()!
            .options.filter((one) => one.selected)
            .map((one) => one.key);

    test("a milestone takes one assignee, and can have nobody", async () => {
        const server = milestoneOf(["Ben"]);
        await open(server, "10");
        const choose = async (key: string) => {
            mockPush.mockClear();
            await fireEvent.press(await screen.findByRole("button", { name: "Assignee, Ben" }));
            await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
            await act(async () => currentPick()!.onPick(key));
        };
        await choose("clara");
        expect(currentPick()!.multiple).toBeUndefined();
        expect(currentPick()!.options[0]!.key).toBe("nobody");
        expect(ticked()).toEqual(["ben"]);
        const path = "patch /api/v2/milestone/5/";
        await waitFor(() =>
            expect(server.written.at(-1)).toEqual({ path, body: { assignee_ids: ["clara"] } })
        );
        await choose("nobody");
        await waitFor(() =>
            expect(server.written.at(-1)).toEqual({ path, body: { assignee_ids: [] } })
        );
    });

    test("an older milestone with several shows one name", async () => {
        await open(milestoneOf(["Ben", "Clara Jensen"]), "10");
        expect(await screen.findByRole("button", { name: "Assignee, Ben" })).toBeOnTheScreen();
    });

    test("a milestone's collaborators are shown and changed, by its task", async () => {
        const server = milestoneOf(["Ben"], ["Ben"]);
        await open(server, "10");
        await fireEvent.press(await screen.findByRole("button", { name: "Collaborators, Ben" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        expect(currentPick()!.multiple).toBe(true);
        await act(async () => currentPick()!.onPick("clara"));
        await waitFor(() =>
            expect(server.written.at(-1)).toEqual({
                path: "/api/v2/task/",
                body: { task_id: 10, collaborators: ["ben", "clara"] },
            })
        );
    });

    test('a task\'s assignee sheet offers no "nobody"', async () => {
        await open();
        await fireEvent.press(button(/^Assignee/));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        expect(currentPick()!.options.map((one) => one.key)).not.toContain("nobody");
    });

    test("with nobody on it, it says so and not the reporter's name", async () => {
        const server = milestoneOf([]);
        await open(server, "10");
        await fireEvent.press(await screen.findByRole("button", { name: "Assignee, Nobody" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        expect(ticked()).toEqual(["nobody"]);
    });
});

describe("writing a comment", () => {
    const setup = async (server = full(), drafts?: Record<string, string>) => {
        const made = await show(server, <TaskScreen id="1" />, typed(drafts));
        const field = await screen.findByLabelText("Comment");
        return { server, field, ...made };
    };

    test("it is sent, the field is empty and the comment is there", async () => {
        const { server, field, chats } = await setup();
        expect(button("Send")).toBeDisabled();
        await fireEvent.changeText(field, "Paper is here");
        await fireEvent.press(button("Send"));
        expect(await screen.findByText("Paper is here")).toBeOnTheScreen();
        expect(field.props.value).toBe("");
        expect(chats.saveDraft).toHaveBeenLastCalledWith("task:1", "");
        expect(server.written).toHaveLength(1);
    });

    test("it stays in the field when it could not be sent", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const { tasks, field } = await setup();
        await act(async () => tasks.onOffline());
        await fireEvent.changeText(field, "Paper is here");
        await fireEvent.press(button("Send"));
        expect(alert).toHaveBeenCalledWith(
            "Comment not sent",
            "You’re offline. Your text is still here."
        );
        expect(field.props.value).toBe("Paper is here");
        expect(button("Send")).toBeEnabled();
    });

    test("what was typed before is still there, and what is typed while it goes stays", async () => {
        const server = full();
        let release = () => {};
        server.slow = new Promise((resolve) => (release = resolve));
        const { field } = await setup(server, { "task:1": "First" });
        expect(field.props.value).toBe("First");
        await fireEvent.press(button("Send"));
        await fireEvent.changeText(field, "First and more");
        await act(async () => release());
        await screen.findByText("First");
        expect(field.props.value).toBe("and more");
    });

    test("sent by a screen that was left, it is not in the field of the next one", async () => {
        const server = full();
        let release = () => {};
        server.slow = new Promise((resolve) => (release = resolve));
        const { chats } = await setup(server, { "task:1": "Paper is here" });
        await fireEvent.press(button("Send"));
        await screen.unmount();
        await act(async () => release());
        await act(async () => new Promise((done) => setTimeout(done, 10)));
        expect(server.written).toHaveLength(1);
        expect(chats.get().drafts["task:1"]).toBe("");
    });

    test("one typed in a notification that still waits stands over the field", async () => {
        const waits = (task: string, text: string) => ({ id: text, task, text, at: 1 });
        await setup();
        await act(async () =>
            setWaitingComments([waits("1", "From the lock screen"), waits("2", "Another task")])
        );
        expect(screen.getByText("From the lock screen")).toBeOnTheScreen();
        expect(screen.getByText("Not sent yet")).toBeOnTheScreen();
        expect(screen.queryByText("Another task")).toBeNull();
        await act(async () => setWaitingComments([]));
        expect(screen.queryByText("From the lock screen")).toBeNull();
    });

    test("one that waits can be had back in the field, or deleted", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const choose = (name: string) =>
            act(async () =>
                alert.mock.lastCall![2]!.find(({ text }) => text === name)!.onPress!()
            );
        const waits = (id: string, text: string) => ({ id, task: "1", text, at: 1 });
        const { field, chats } = await setup(full(), { "task:1": "Half" });
        const both = [waits("a", "First one"), waits("b", "Second one")];
        await act(async () => setWaitingComments(both));

        await fireEvent.press(screen.getByRole("button", { name: /First one/ }));
        await choose("Edit");
        expect(field.props.value).toBe("Half\nFirst one");
        expect(chats.get().drafts["task:1"]).toBe("Half\nFirst one");
        expect(screen.queryByRole("button", { name: /First one/ })).toBeNull();

        await fireEvent.press(screen.getByRole("button", { name: /Second one/ }));
        await choose("Delete");
        expect(screen.queryByText("Second one")).toBeNull();
        // A look at the phone that began before does not bring them back.
        await act(async () => setWaitingComments(both));
        expect(screen.queryByText("Second one")).toBeNull();
    });

    test("a person of the project can be named", async () => {
        const { server, field } = await setup();
        await fireEvent.changeText(field, "@");
        await fireEvent(field, "selectionChange", {
            nativeEvent: { selection: { start: 1, end: 1 } },
        });
        // Oneself is not offered.
        await screen.findByRole("button", { name: "Mention Ben" });
        expect(screen.queryByRole("button", { name: "Mention Mika" })).toBeNull();
        await fireEvent.press(button("Mention Ben"));
        await fireEvent.press(button("Send"));
        expect(JSON.stringify(server.written[0]?.body)).toContain('"userId":"ben"');
    });
});

describe("what a person does with a comment", () => {
    const options = (name: string) => `Options for ${name}’s comment`;
    const hers = () => options("Clara Jensen");
    const mine = () => options("Mika");
    const talk = () => {
        const server = full();
        server.comments["1"] = [
            comment(31, { messageId: "m-31" }),
            comment(32, {
                senderId: "me",
                senderName: "Mika",
                reactions: [{ id: 1, emoji: "👍", sender: { userId: "ben", userName: "Ben" } }],
            }),
        ];
        return server;
    };
    const setup = async (server = talk()) => {
        const made = await show(server, <TaskScreen id="1" />);
        await screen.findByText("Comment 31");
        return { server, ...made };
    };
    const written = (server: FakeTaskServer) => server.written.map(({ path }) => path);

    test("only one's own can be changed or deleted", async () => {
        await setup();
        expect(menuChoices(hers())).toEqual([
            "Add a reaction",
            "Copy",
            "Keep for later…",
            "Copy link",
        ]);
        expect(subChoices(hers(), "Keep for later…")).toEqual([
            "Flag for later",
            "Remind me…",
            "Add to To-Do",
        ]);
        // It has no chat message to flag: the one thing left to keep stands by itself.
        expect(menuChoices(mine())).toEqual([
            "Add a reaction",
            "Copy",
            "Edit",
            "Add to To-Do",
            "Copy link",
            "Delete",
        ]);
    });

    test("its link is copied, with the comment in it", async () => {
        await setup();
        await chooseFrom(hers(), "Copy link");
        expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
            "https://genosai.dev/workspace/tasks/project/1/task/1/comment/31"
        );
    });

    test("a tap on a reaction adds one's own, and another takes it back", async () => {
        const { server } = await setup();
        await fireEvent.press(button("👍 1"));
        expect(await screen.findByRole("button", { name: "👍 2" })).toBeOnTheScreen();
        await fireEvent.press(button("👍 2"));
        expect(await screen.findByRole("button", { name: "👍 1" })).toBeOnTheScreen();
        expect(written(server)).toEqual([
            "post /api/v2/task/comment/reaction/",
            "delete /api/v2/task/comment/reaction/",
        ]);
    });

    test("a reaction that is not taken is taken back, and it says so", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = talk();
        server.refuse.set("write /api/v2/task/comment/reaction/", new ApiError("forbidden"));
        await setup(server);
        await fireEvent.press(button("👍 1"));
        await waitFor(() => expect(alert).toHaveBeenCalled());
        expect(screen.getByRole("button", { name: "👍 1" })).toBeOnTheScreen();
    });

    test("deleting asks first, and one that is refused comes back", async () => {
        const sheet = jest
            .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
            .mockImplementation((_options, chosen) => chosen(0));
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = talk();
        server.refuse.set("write /api/v2/task/comment/", new ApiError("forbidden"));
        await setup(server);
        await chooseFrom(mine(), "Delete");
        expect(sheet).toHaveBeenCalled();
        await waitFor(() => expect(alert).toHaveBeenCalled());
        expect(screen.getByText("Comment 32")).toBeOnTheScreen();
        server.refuse.clear();
        await chooseFrom(mine(), "Delete");
        await waitFor(() => expect(screen.queryByText("Comment 32")).toBeNull());
        expect(server.comments["1"]).toHaveLength(1);
    });

    test("new words take the place of the old, in the field that wrote them", async () => {
        const { server } = await setup();
        const before = screen.getByLabelText("Comment");
        await fireEvent.changeText(before, "Half written");
        await chooseFrom(mine(), "Edit");
        const field = screen.getByDisplayValue("Comment 32");
        await fireEvent.changeText(field, "Better words");
        await fireEvent.press(button("Save"));
        expect(await screen.findByText("Better words")).toBeOnTheScreen();
        expect(written(server)).toEqual(["put /api/v2/task/comment/"]);
        // What was being written comes back.
        expect(screen.getByDisplayValue("Half written")).toBeOnTheScreen();
    });

    test("without a connection nothing is sent, and it says so", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const { server, tasks } = await setup();
        await act(async () => tasks.onOffline());
        await fireEvent.press(button("👍 1"));
        await waitFor(() => expect(alert).toHaveBeenCalled());
        expect(screen.getByRole("button", { name: "👍 1" })).toBeOnTheScreen();
        expect(server.written).toEqual([]);
    });

    test("holding a reaction asks who gave it, in the sheet the chat has", async () => {
        await setup();
        await fireEvent(button("👍 1"), "longPress");
        expect(mockPush).toHaveBeenCalledWith({
            pathname: "/reactions",
            params: { taskId: "1", commentId: "32", emoji: "👍" },
        });
    });
});

describe("a comment, with report and block and the to-dos", () => {
    const ben = "Options for Ben’s comment";
    const talk = () => {
        const server = full();
        server.comments["1"] = [
            comment(31, {
                senderId: "ben",
                senderName: "Ben",
                reactions: [
                    { id: 1, emoji: "👍", sender: { userId: "clara", userName: "Clara" } },
                    { id: 2, emoji: "🎉", sender: { userId: "ben", userName: "Ben" } },
                ],
            }),
            comment(32, { senderId: "me", senderName: "Mika" }),
        ];
        return server;
    };

    test("one's own comment cannot be reported, and another's can", async () => {
        const { safety } = await safetyOf({});
        await show(talk(), <TaskScreen id="1" />, typed(), { safety });
        await screen.findByText("Comment 31");
        expect(menuChoices("Options for Mika’s comment")).not.toContain("Report comment");
        await chooseFrom(ben, "Report comment");
        await waitFor(() => expect(mockPush).toHaveBeenCalled());
        safety.stop();
    });

    test("a blocked person's reaction is neither shown nor counted", async () => {
        const { safety } = await safetyOf({ blocked: [["clara", "Clara Jensen"]] });
        const server = talk();
        await show(server, <TaskScreen id="1" />, typed(), { safety });
        await screen.findByText("Comment 31");
        expect(screen.queryByText("👍", hidden)).toBeNull();
        expect(screen.getByText("🎉", hidden)).toBeOnTheScreen();
        await screen.rerender(<WhoScreen of={{ taskId: "1", commentId: 31 }} />);
        await screen.findByText("Ben");
        expect(screen.queryByText("Clara")).toBeNull();
        safety.stop();
    });

    test("it goes to quick capture as a to-do, with the way back to it", async () => {
        const { capture } = await captureOf();
        await show(talk(), <TaskScreen id="1" />, typed(), { capture });
        await screen.findByText("Comment 31");
        await chooseFrom(ben, "Add to To-Do");
        await waitFor(() =>
            expect(capture.get().draft).toMatchObject({
                kind: "todo",
                text: "Comment 31",
                source: {
                    href: "https://genosai.dev/workspace/tasks/project/1/task/1/comment/31",
                },
            })
        );
        expect(mockPush).toHaveBeenCalledWith("/capture");
    });
});

describe("changing the title", () => {
    const setup = async (server = full()) => {
        const made = await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Edit title" }));
        return { server, field: screen.getByLabelText("Edit title"), ...made };
    };

    test("the new one stands where the old one did, and is saved once", async () => {
        const { server, field } = await setup();
        await fireEvent.changeText(field, "  A shorter title\n");
        await fireEvent(field, "blur");
        expect(await screen.findByText("A shorter title")).toBeOnTheScreen();
        expect(server.written).toHaveLength(1);
        expect(server.written[0]).toMatchObject({
            body: { task_id: 1, title: "A shorter title" },
        });
    });

    test("an empty field changes nothing", async () => {
        const { server, field } = await setup();
        await fireEvent.changeText(field, "   ");
        await fireEvent(field, "blur");
        expect(screen.getByRole("button", { name: "Edit title" })).toBeOnTheScreen();
        expect(server.written).toEqual([]);
    });

    test("one that is refused stays in the field, and it says so", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = full();
        server.refuse.set("write /api/v2/task/", new ApiError("forbidden"));
        const { field } = await setup(server);
        await fireEvent.changeText(field, "A shorter title");
        await fireEvent(field, "blur");
        await waitFor(() => expect(alert).toHaveBeenCalled());
        expect(screen.getByDisplayValue("A shorter title")).toBeOnTheScreen();
    });
});

describe("the tags of a task", () => {
    test("they are shown, and each tick in the sheet is saved", async () => {
        const server = full();
        server.change(1, {
            tags: [{ tagName: "old", tagColor: "#eeeeee", tagTextColor: "#111111" }],
        });
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Tags, old" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        const sheet = currentPick()!;
        expect(sheet.options.map((one) => [one.name, !!one.selected])).toEqual([
            ["bug", false],
            ["frontend", false],
            ["old", true],
        ]);
        await act(async () => sheet.onPick("bug"));
        await act(async () => sheet.onPick("old"));
        expect(await screen.findByRole("button", { name: "Tags, bug" })).toBeOnTheScreen();
        expect(server.written.at(-1)).toMatchObject({
            body: {
                task_id: 1,
                tags: [{ tagName: "bug", tagColor: "#fee2e2", tagTextColor: "#991b1b" }],
            },
        });
    });
});

describe("adding a sub-task", () => {
    const setup = async (server = full()) => {
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Add sub-task" }));
        return { server, field: screen.getByLabelText("Add sub-task") };
    };

    test("return adds it under this task, and the field is ready for the next", async () => {
        const { server, field } = await setup();
        await fireEvent.changeText(field, "Order the paper");
        await fireEvent(field, "submitEditing");
        expect(await screen.findByText("Order the paper")).toBeOnTheScreen();
        expect(field.props.value).toBe("");
        expect(server.written).toHaveLength(1);
        expect(server.written[0]).toMatchObject({
            body: { parent_task_id: 1, title: "Order the paper", is_init_task: false },
        });
    });

    test("words that could not be added stay, and go again under the same id", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = full();
        server.lose = true;
        const { field } = await setup(server);
        await fireEvent.changeText(field, "Order the paper");
        await fireEvent(field, "submitEditing");
        await waitFor(() => expect(alert).toHaveBeenCalled());
        expect(field.props.value).toBe("Order the paper");
        server.lose = false;
        await fireEvent(field, "submitEditing");
        await waitFor(() => expect(field.props.value).toBe(""));
        const ids = server.written.map(
            (one) => (one.body as { correlation_id: string }).correlation_id
        );
        expect(ids).toHaveLength(2);
        expect(ids[0]).toBe(ids[1]);
        expect(screen.getAllByText("Order the paper")).toHaveLength(1);
    });

    test("at the plan's limit it says so, and the words stay", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = full();
        const { field } = await setup(server);
        server.refuse.set("write /api/v2/task/", new ApiError("server", 429, false, false, true));
        await fireEvent.changeText(field, "Order the paper");
        await fireEvent(field, "submitEditing");
        await waitFor(() =>
            expect(alert).toHaveBeenCalledWith(
                "Not created",
                "Not saved. Your plan has no room for more of these. Your text is still here"
            )
        );
        expect(field.props.value).toBe("Order the paper");
    });
});

describe("who helps with a task, and when it starts", () => {
    test("each tick in the sheet of people is saved, by their ids", async () => {
        const server = full();
        server.change(1, { collaborators: [{ userId: "ben", userName: "Ben" }] });
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Collaborators, Ben" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        await act(async () => currentPick()!.onPick("clara"));
        expect(server.written.at(-1)).toMatchObject({
            body: { task_id: 1, collaborators: ["ben", "clara"] },
        });
    });
});

describe("where a task hangs and what it waits for", () => {
    test("empty ones wait behind a row, and one can be chosen", async () => {
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Part of, None" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        const chosen = currentPick()!.options[0]!;
        await act(async () => currentPick()!.onPick(chosen.key));
        await waitFor(() =>
            expect(server.written.at(-1)).toMatchObject({
                body: { task_id: 1, parent_task_id: Number(chosen.key) },
            })
        );
    });
});

describe("removing and adding what blocks, and the milestone", () => {
    const tied = () => {
        const server = full();
        server.details["1"] = {
            blockers: [
                { otherTaskId: 4, dependencyId: 9, title: "First", effectiveStatus: "Open" },
            ],
        };
        return server;
    };
    const open = async (server: FakeTaskServer) => {
        await show(server, <TaskScreen id="1" />);
        await screen.findByLabelText(/^Blocked by, /, hidden);
    };

    test("a blocker is removed", async () => {
        const server = tied();
        await open(server);
        await chooseFrom("Blocked by", "Remove “First”");
        await waitFor(() =>
            expect(server.written.at(-1)!.path).toBe("delete /api/v2/task/dependency/9/")
        );
    });

    test("one more is added, and not one that is there already", async () => {
        const server = tied();
        await open(server);
        expect(menuChoices("Blocked by")).toEqual(["Open “First”", "Add…", "Remove “First”"]);
        await chooseFrom("Blocked by", "Add…");
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        const keys = currentPick()!.options.map(({ key }) => key);
        expect(keys).not.toContain("1");
        expect(keys).not.toContain("4");
        await act(async () => currentPick()!.onPick(keys[0]!));
        await waitFor(() =>
            expect(server.written.at(-1)).toEqual({
                path: "/api/v2/task/dependency/",
                body: { blocker_task_id: Number(keys[0]), blocked_task_id: 1 },
            })
        );
    });

    test("a milestone is chosen from the project's, and taken away", async () => {
        const server = full();
        server.tasks.push(task(90, { title: "Opening day", isMilestone: true, milestoneId: 7 }));
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(screen.getByRole("button", { name: "Milestone, None" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        expect(currentPick()!.options.map(({ key }) => key)).toEqual(["90"]);
        await act(async () => currentPick()!.onPick("90"));
        await waitFor(() =>
            expect(server.written.at(-1)!.body).toEqual({ task_id: 1, milestone: 7 })
        );
    });

    test("a set milestone can be taken away", async () => {
        const server = full();
        server.details["1"] = { card: { milestone: { taskId: 90, title: "Opening day" } } };
        await show(server, <TaskScreen id="1" />);
        await screen.findByLabelText("Milestone, Opening day", hidden);
        await chooseFrom("Milestone", "Remove");
        await waitFor(() =>
            expect(server.written.at(-1)!.body).toEqual({ task_id: 1, milestone: null })
        );
    });
});

describe("the fields a project added", () => {
    const fields = [
        {
            fieldId: 1,
            fieldName: "Team",
            fieldType: "tag",
            options: [
                { id: "a", label: "Design", color: "mistyrose" },
                { id: "b", label: "Web", color: "lightblue" },
            ],
        },
        { fieldId: 2, fieldName: "Vendor", fieldType: "text" },
        { fieldId: 3, fieldName: "Checked by", fieldType: "member" },
    ];
    const filled = () => {
        const server = full();
        server.fields = fields;
        server.details["1"] = {
            task: { customFieldValues: { "1": ["a"], "9": "of a field that is gone" } },
        };
        return server;
    };
    const values = (server: FakeTaskServer) => server.written.at(-1)!.body.custom_field_values;

    test("set and empty ones are all in the details", async () => {
        await show(filled(), <TaskScreen id="1" />);
        expect(await screen.findByRole("button", { name: "Team, Design" })).toBeOnTheScreen();
        expect(screen.getByRole("button", { name: "Vendor, None" })).toBeOnTheScreen();
    });

    test("one more option is ticked, and the other values are kept", async () => {
        const server = filled();
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: "Team, Design" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        await act(async () => currentPick()!.onPick("b"));
        await waitFor(() =>
            expect(values(server)).toEqual({ "1": ["a", "b"], "9": "of a field that is gone" })
        );
    });

    test("words are typed, and a person is chosen", async () => {
        const server = filled();
        const prompt = jest.spyOn(Alert, "prompt").mockImplementation((...asked) => {
            const buttons = asked[2] as { onPress?: (text: string) => void }[];
            buttons[1]!.onPress!("Paper Co");
        });
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(screen.getByRole("button", { name: "Vendor, None" }));
        await waitFor(() => expect(values(server)).toMatchObject({ "2": "Paper Co" }));
        await fireEvent.press(screen.getByRole("button", { name: "Checked by, None" }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        await act(async () => currentPick()!.onPick("ben"));
        await waitFor(() => expect(values(server)).toMatchObject({ "3": "ben" }));
        prompt.mockRestore();
    });
});

describe("the links and files of a task", () => {
    const filled = () => {
        const server = full();
        server.details["1"] = {
            task: {
                links: [{ url: "https://example.com/a", title: "Pictures" }],
                attachments: [{ attachment_id: 4, file_url: "/media/plan.pdf", name: "plan.pdf" }],
            },
        };
        return server;
    };
    const sure = () =>
        jest
            .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
            .mockImplementation((_, chosen) => chosen(0));
    const open = async (server: FakeTaskServer) => {
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Pictures", hidden);
    };

    test("a link is added to those that are there", async () => {
        const server = filled();
        await open(server);
        await fireEvent.press(button("Add link"));
        const field = screen.getByLabelText("Add link");
        await fireEvent.changeText(field, "example.org/b");
        await fireEvent(field, "submitEditing");
        await waitFor(() =>
            expect(server.written.at(-1)!.body.links).toEqual([
                { url: "https://example.com/a", title: "Pictures" },
                { url: "https://example.org/b", title: "" },
            ])
        );
    });

    test("words that are no address stay in the field", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = filled();
        await open(server);
        await fireEvent.press(button("Add link"));
        const field = screen.getByLabelText("Add link");
        await fireEvent.changeText(field, "not a link");
        await fireEvent(field, "submitEditing");
        await waitFor(() => expect(alert).toHaveBeenCalledWith("That is not a web address"));
        expect(server.written).toEqual([]);
        expect(screen.getByLabelText("Add link").props.value).toBe("not a link");
        alert.mockRestore();
    });

    test("a link and a file are taken off after asking", async () => {
        const server = filled();
        const asked = sure();
        await open(server);
        await chooseFrom("Options for Pictures", "Remove “Pictures”");
        await waitFor(() => expect(server.written.at(-1)!.body.links).toEqual([]));
        await chooseFrom("Options for plan.pdf", "Remove “plan.pdf”");
        await waitFor(() =>
            expect(server.written.at(-1)!.path).toBe("delete /api/v2/task/attachment/")
        );
        asked.mockRestore();
    });

    test("a file that did not arrive is said, also after the screen is left", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        let fail = () => {};
        jest.mocked(attachToTask).mockReturnValueOnce(
            new Promise((_, no) => (fail = () => no(new ApiError("offline"))))
        );
        await open(filled());
        await chooseFrom("Add a file", "Files");
        await waitFor(() => expect(attachToTask).toHaveBeenCalled());
        expect(pickedInUse()).toBe(true);
        await screen.unmount();
        await act(async () => fail());
        expect(pickedInUse()).toBe(false);
        expect(alert).toHaveBeenCalledWith(
            "Not changed",
            expect.stringContaining("1 of 1 files were not added to “Order printer paper”.")
        );
        alert.mockRestore();
    });

    test("a chosen file goes up", async () => {
        await open(filled());
        await chooseFrom("Add a file", "Files");
        await waitFor(() =>
            expect(attachToTask).toHaveBeenCalledWith(
                "1",
                expect.objectContaining({ name: "a.pdf" }),
                // The new file's own id.
                expect.any(String)
            )
        );
    });
});

describe("what is done with a task as a whole", () => {
    const item = (name: string) => screen.queryByRole("menuitem", { name });
    const sure = () =>
        jest.spyOn(Alert, "alert").mockImplementation((title, body, buttons) => {
            expect(title).toBe("Delete “Order printer paper”?");
            expect(body).toContain("sub-tasks, comments and files");
            buttons?.find((one) => one.style === "destructive")?.onPress?.();
        });

    test("deleted after asking, and the screen is left", async () => {
        const asked = sure();
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Delete task")).toBeOnTheScreen());
        await fireEvent.press(item("Delete task")!);
        await waitFor(() =>
            expect(server.written.at(-1)!.body).toEqual({ task_id: 1, status: "Deleted" })
        );
        expect(mockBack).toHaveBeenCalled();
        asked.mockRestore();
    });

    test("muted and turned on again, and what else was muted is kept", async () => {
        const other = { target_type: "note", target_id: "3", note_type: 2 };
        const server = full();
        server.mutes = [other];
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Mute notifications")).toBeOnTheScreen());
        await fireEvent.press(item("Mute notifications")!);
        await waitFor(() =>
            expect(server.written.at(-1)!.body).toEqual({
                muted_targets: [
                    other,
                    { target_type: "task", target_id: "1", label: "Order printer paper" },
                ],
            })
        );
        server.mutes = server.written.at(-1)!.body.muted_targets as typeof server.mutes;
        await fireEvent.press(button("Notifications, Muted"));
        await waitFor(() =>
            expect(server.written.at(-1)!.body).toEqual({ muted_targets: [other] })
        );
        expect(item("Mute notifications")).toBeOnTheScreen();
    });

    test("a set reminder is a row, and leads to the times", async () => {
        const server = full();
        server.reminders = [{ taskId: 1, remindAt: "2030-01-05T09:00:00Z" }];
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: /^Reminder, / }));
        expect(mockPush).toHaveBeenLastCalledWith("/remind?taskId=1");
    });

    test("a time is chosen in the sheet", async () => {
        const server = full();
        await show(server, <TaskRemindScreen id="1" />);
        await fireEvent.press(await screen.findByRole("button", { name: /^In 1 hour/ }));
        await waitFor(() => expect(server.written.at(-1)!.path).toBe("/api/v2/task/1/reminder/"));
        expect(server.written.at(-1)!.body.remindAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    });

    test("without a note and a thread: one can be made, there is no thread to open", async () => {
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Create note")).toBeOnTheScreen());
        expect(item("Open note")).toBeNull();
        expect(item("Open replies")).toBeNull();
        await fireEvent.press(item("History")!);
        expect(mockPush).toHaveBeenLastCalledWith("/history?taskId=1");
    });

    test("the note and the thread open", async () => {
        const server = full();
        server.notes = [
            { noteId: 8, parentNoteId: 7 },
            { noteId: 7, parentNoteId: null },
        ];
        server.details["1"] = { task: { chatId: "c-1", threadId: "m-1" } };
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Open note")).toBeOnTheScreen());
        await fireEvent.press(item("Open note")!);
        expect(mockPush).toHaveBeenLastCalledWith(expect.stringContaining("/note/7"));
        await fireEvent.press(item("Open replies")!);
        expect(mockPush).toHaveBeenLastCalledWith(expect.stringContaining("c-1"));
    });

    const makes = (server: FakeTaskServer) =>
        server.written.filter(({ path }) => path === "/api/v2/note/task/");
    const shown = async (server: FakeTaskServer) => {
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Create note")).toBeOnTheScreen());
    };

    test("a note is made once, opens, and is then offered to open", async () => {
        const server = full();
        await shown(server);
        let done = () => {};
        server.slow = new Promise((go) => (done = go));
        await fireEvent.press(item("Create note")!);
        await fireEvent.press(item("Create note")!);
        expect(title.now).toBe("Creating…");
        await act(async () => done());
        await waitFor(() => expect(item("Open note")).toBeOnTheScreen());
        expect(makes(server)).toHaveLength(1);
        expect(makes(server)[0]!.body).toMatchObject({
            task_id: 1,
            project_id: 1,
            parent_note_id: null,
            title: "Order printer paper",
        });
        expect(mockPush).toHaveBeenLastCalledWith(expect.stringContaining("/note/500"));
        expect(item("Create note")).toBeNull();
    });

    test("a note that somebody made meanwhile is opened, not made again", async () => {
        const server = full();
        await shown(server);
        server.notes = [{ noteId: 7, parentNoteId: null }];
        await fireEvent.press(item("Create note")!);
        await waitFor(() => expect(item("Open note")).toBeOnTheScreen());
        expect(makes(server)).toEqual([]);
        expect(mockPush).toHaveBeenLastCalledWith(expect.stringContaining("/note/7"));
    });

    test.each([
        ["offline", new ApiError("offline"), "You’re offline. Try again when you’re connected."],
        [
            "a refusal",
            new ApiError("forbidden", 403, true),
            "You can’t change this here. The task is as it was.",
        ],
    ])("%s is said when a note is not made", async (_name, error, said) => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = full();
        await shown(server);
        server.refuse.set("write /api/v2/note/task/", error);
        await fireEvent.press(item("Create note")!);
        await waitFor(() => expect(alert).toHaveBeenCalledWith("The note was not made", said));
        expect(item("Create note")).toBeOnTheScreen();
        expect(item("Open note")).toBeNull();
        alert.mockRestore();
    });

    test("the history says who did what", async () => {
        const server = full();
        server.history = [
            {
                activityId: 2,
                actionType: "status_changed",
                newValue: "WIP",
                actor: { userName: "Ben" },
                tsCreatedAt: "2026-12-24T08:30:00Z",
            },
            { activityId: 1, actionType: "something_new", newValue: "12" },
        ];
        const made = await show(server, <Text>x</Text>);
        await made.tasks.refresh("task:1");
        await screen.rerender(<HistoryScreen id="1" />);
        expect(await screen.findByText("Status: In progress")).toBeOnTheScreen();
        expect(screen.getByText(/^Ben · /)).toBeOnTheScreen();
        // What the app does not know is still a line, and an id is not shown.
        expect(screen.getByText("Changed")).toBeOnTheScreen();
    });

    test("a finished task stays", async () => {
        const server = full();
        server.change(1, { status: "Closed" });
        await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(item("Copy link")).toBeOnTheScreen());
        expect(item("Delete task")).toBeNull();
    });
});

describe("what is asked beside the task", () => {
    const beside = ["notification-preferences", "reminders", "note/task", "custom-fields"];
    const asked = (server: FakeTaskServer) =>
        server.calls
            .map(({ path }) => path)
            .filter((path) => beside.some((p) => path.includes(p)));

    test("the stored page shows first, and they follow the task and its comments", async () => {
        const server = full();
        const db = nodeDatabase();
        const earlier = await testTasks(server, db);
        await earlier.tasks.refresh("task:1");
        earlier.tasks.stop();
        server.calls.length = 0;
        let answer = () => {};
        server.gate = new Promise((go) => (answer = go));
        const made = await testTasks(server, db);
        // What the fields ask for is asked when their rows are drawn.
        choices.set({ taskDetails: true });
        jest.mocked(useDataState).mockReturnValue({
            status: "ready",
            data: { tasks: made.tasks, files: null, outgoing: null, chats: typed() },
        } as unknown as DataState);
        await render(<TaskScreen id="1" />);
        // From the device, while the server has not answered.
        expect(await screen.findByText("Order printer paper", hidden)).toBeOnTheScreen();
        expect(asked(server)).toEqual([]);
        server.gate = null;
        await act(async () => answer());
        await waitFor(() => expect(asked(server)).toHaveLength(beside.length));
        const paths = server.calls.map(({ path }) => path);
        const first = paths.findIndex((path) => beside.some((p) => path.includes(p)));
        expect(paths.indexOf("/api/v2/task/comment/")).toBeGreaterThanOrEqual(0);
        expect(paths.indexOf("/api/v2/task/comment/")).toBeLessThan(first);
        expect(paths.lastIndexOf("/api/v2/task/getTask/")).toBeLessThan(first);
    });

    test("not asked again within a short time, and asked after it", async () => {
        const server = full();
        const made = await show(server, <TaskScreen id="1" />);
        await waitFor(() => expect(asked(server)).toHaveLength(beside.length));
        await screen.unmount();
        await render(<TaskScreen id="1" />);
        await screen.findByText("Order printer paper", hidden);
        await act(async () => made.tasks.refresh("task:1"));
        expect(asked(server)).toHaveLength(beside.length);
        const later = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
        await screen.unmount();
        await render(<TaskScreen id="1" />);
        await waitFor(() => expect(asked(server)).toHaveLength(beside.length * 2));
        later.mockRestore();
    });
});

/**
 * The page on the phone can be older than the task on the server. Only what the person changed
 * may change there.
 */
describe("what others changed meanwhile is not lost", () => {
    const url = (end: string) => `https://example.com/${end}`;
    const made = () => {
        const server = full();
        server.fields = [
            {
                fieldId: 1,
                fieldName: "Team",
                fieldType: "tag",
                options: [
                    { id: "a", label: "Design", color: "mistyrose" },
                    { id: "b", label: "Web", color: "lightblue" },
                    { id: "c", label: "Ops", color: "lightblue" },
                ],
            },
            { fieldId: 2, fieldName: "Vendor", fieldType: "text" },
            { fieldId: 3, fieldName: "Checked by", fieldType: "member" },
        ];
        server.details["1"] = {
            task: {
                customFieldValues: { "1": ["a"] },
                links: [{ url: url("a"), title: "Pictures" }],
                tags: [{ tagName: "old", tagColor: "#eeeeee", tagTextColor: "#111111" }],
                collaborators: [{ userId: "ben", userName: "Ben" }],
            },
        };
        return server;
    };
    const stored = (server: FakeTaskServer) => server.details["1"]!.task as Record<string, any>;
    /** A colleague, on the web, after the phone drew its page. */
    const colleague = (server: FakeTaskServer, over: object) =>
        Object.assign(stored(server), over);
    const open = async (server: FakeTaskServer) => {
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Pictures", hidden);
        await screen.findByRole("button", { name: "Team, Design" });
    };
    const hold = (server: FakeTaskServer) => {
        let release = () => {};
        server.slow = new Promise<void>((go) => (release = go));
        return () => act(async () => release());
    };
    const sheetOf = async (row: string | RegExp) => {
        mockPush.mockClear();
        await fireEvent.press(screen.getByRole("button", { name: row }));
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/pick"));
        return currentPick()!;
    };
    const vendor = () => {
        const prompt = jest.spyOn(Alert, "prompt").mockImplementation((...asked) => {
            const buttons = asked[2] as { onPress?: (text: string) => void }[];
            buttons[1]!.onPress!("Paper Co");
        });
        return prompt;
    };

    test("a field a colleague set stays when another is set", async () => {
        const server = made();
        await open(server);
        colleague(server, { customFieldValues: { "1": ["a"], "2": "Their Co" } });
        const sheet = await sheetOf("Checked by, None");
        await act(async () => sheet.onPick("ben"));
        await waitFor(() =>
            expect(stored(server).customFieldValues).toEqual({
                "1": ["a"],
                "2": "Their Co",
                "3": "ben",
            })
        );
    });

    test("one field and then another at once on a slow network: both stay", async () => {
        const server = made();
        const prompt = vendor();
        await open(server);
        const release = hold(server);
        await fireEvent.press(screen.getByRole("button", { name: "Vendor, None" }));
        const sheet = await sheetOf("Checked by, None");
        await act(async () => sheet.onPick("ben"));
        await release();
        await waitFor(() =>
            expect(stored(server).customFieldValues).toEqual({
                "1": ["a"],
                "2": "Paper Co",
                "3": "ben",
            })
        );
        prompt.mockRestore();
    });

    test("quick ticks in a tag field go one after the other, and all of them count", async () => {
        const server = made();
        await open(server);
        const release = hold(server);
        const sheet = await sheetOf("Team, Design");
        await act(async () => sheet.onPick("b"));
        await act(async () => sheet.onPick("c"));
        await act(async () => sheet.onPick("a"));
        // The next waits until the one before it is saved.
        expect(server.written).toHaveLength(1);
        await release();
        await waitFor(() => expect(stored(server).customFieldValues).toEqual({ "1": ["b", "c"] }));
    });

    test("a link is added to what the server has, and taken off without the others", async () => {
        const server = made();
        await open(server);
        const theirs = { url: url("theirs"), title: "Theirs" };
        colleague(server, { links: [...stored(server).links, theirs] });
        await fireEvent.press(button("Add link"));
        const field = screen.getByLabelText("Add link");
        await fireEvent.changeText(field, "example.com/mine");
        await fireEvent(field, "submitEditing");
        await waitFor(() =>
            expect(stored(server).links.map((one: { url: string }) => one.url)).toEqual([
                url("a"),
                url("theirs"),
                url("mine"),
            ])
        );
        const later = { url: url("later"), title: "Later" };
        colleague(server, { links: [...stored(server).links, later] });
        const asked = jest
            .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
            .mockImplementation((_, chosen) => chosen(0));
        await chooseFrom("Options for Pictures", "Remove “Pictures”");
        await waitFor(() =>
            expect(stored(server).links.map((one: { url: string }) => one.url)).toEqual([
                url("theirs"),
                url("mine"),
                url("later"),
            ])
        );
        asked.mockRestore();
    });

    test("a tag a colleague gave stays when another is ticked", async () => {
        const server = made();
        await open(server);
        colleague(server, {
            tags: [
                ...stored(server).tags,
                { tagName: "urgent", tagColor: "#ffffff", tagTextColor: "#000000" },
            ],
        });
        const sheet = await sheetOf("Tags, old");
        await act(async () => sheet.onPick("bug"));
        await act(async () => sheet.onPick("old"));
        await waitFor(() =>
            expect(stored(server).tags.map((one: { tagName: string }) => one.tagName)).toEqual([
                "urgent",
                "bug",
            ])
        );
    });

    test("a person a colleague added stays when another is added or taken off", async () => {
        const server = made();
        await open(server);
        colleague(server, {
            collaborators: [...stored(server).collaborators, { userId: "dee", userName: "Dee" }],
        });
        const sheet = await sheetOf("Collaborators, Ben");
        await act(async () => sheet.onPick("clara"));
        await act(async () => sheet.onPick("ben"));
        await waitFor(() =>
            expect(
                stored(server).collaborators.map((one: { userId: string }) => one.userId)
            ).toEqual(["dee", "clara"])
        );
    });

    test("a change the server refuses is said, and the next one still goes", async () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const server = made();
        await open(server);
        server.refuse.set("write /api/v2/task/", new ApiError("rejected", 400, true));
        const sheet = await sheetOf("Team, Design");
        await act(async () => sheet.onPick("b"));
        await waitFor(() => expect(alert).toHaveBeenCalled());
        server.refuse.clear();
        await act(async () => sheet.onPick("c"));
        await waitFor(() => expect(stored(server).customFieldValues["1"]).toEqual(["a", "c"]));
        alert.mockRestore();
    });
});

describe("a task that repeats", () => {
    const monthly = {
        id: 1,
        frequency: "monthly",
        weekdays: [],
        monthDay: 25,
        daysBefore: 0,
        state: "active",
        date: "2026-12-25",
    };
    const one = (repeat: object | null | undefined) => {
        const server = new FakeTaskServer();
        server.tasks = [task(1, { title: "Send the invoices", repeat })];
        if (repeat !== undefined) server.details["1"] = { task: { repeat } };
        return server;
    };

    test("nothing of it shows while the server does not offer it", async () => {
        await show(one(undefined), <TaskScreen id="1" />);
        await screen.findByText("Send the invoices");
        expect(screen.queryByRole("button", { name: "Repeat", ...hidden })).toBeNull();
    });

    test("one that does not repeat has its row in the details", async () => {
        await show(one(null), <TaskScreen id="1" />);
        await screen.findByText("Send the invoices");
        await fireEvent.press(button("Repeat, None"));
        expect(mockPush).toHaveBeenCalledWith({ pathname: "/task-repeat", params: { id: "1" } });
    });

    test("one that repeats says its rule, and leads to an earlier task still open", async () => {
        const server = one({ ...monthly, earlierOpen: { count: 1, taskId: 9 } });
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Send the invoices");
        expect(button("Repeat, Monthly on the 25th")).toBeOnTheScreen();
        expect(screen.queryByRole("button", { name: "Repeat" })).toBeNull();
        await fireEvent.press(button("Earlier tasks, 1 still open"));
        expect(mockPush).toHaveBeenCalledWith("/task/9");
    });

    test("its row in a list carries the mark, and says the rule", async () => {
        await show(one({ ...monthly, state: "paused" }), <TasksScreen />);
        await screen.findByText("Send the invoices");
        expect(button(/Repeat\. Monthly on the 25th\. Paused$/)).toBeOnTheScreen();
    });
});

describe("long sections", () => {
    const many = (over: object = {}, from = 1, count = 7) =>
        Array.from({ length: count }, (_, at) =>
            task(from + at, { title: `Job ${from + at}`, ...over })
        );

    test("of a status the first few show, the others when asked for, and back", async () => {
        const server = new FakeTaskServer();
        server.tasks = [...many(), task(20, { title: "Other", status: "WIP" })];
        await show(server, <ProjectScreen id={1} />);
        await screen.findByText("Other");
        const jobs = () => screen.queryAllByText(/^Job /).length;
        expect(jobs()).toBe(5);
        expect(headers()).toEqual(["Open, 7", "In progress, 1"]);
        await fireEvent.press(button("Show all (7), Open"));
        expect(jobs()).toBe(7);
        await fireEvent.press(button("Show less, Open"));
        expect(jobs()).toBe(5);
    });

    test("a list that is one section is not cut", async () => {
        const server = new FakeTaskServer();
        server.tasks = many();
        await show(server, <ProjectScreen id={1} />);
        expect(await screen.findByText("Job 7")).toBeOnTheScreen();
        expect(screen.queryByText("Show all (7)")).toBeNull();
    });

    test("of the tasks under a task the first few show, and the finished ones as before", async () => {
        const server = new FakeTaskServer();
        server.tasks = [
            task(1, { title: "Parent" }),
            ...many({ parentTaskId: 1 }, 2),
            task(30, { title: "Done job", parentTaskId: 1, status: "Closed" }),
        ];
        await show(server, <TaskScreen id="1" />);
        await screen.findByText("Job 2");
        expect(screen.queryByText("Job 8")).toBeNull();
        expect(screen.queryByText("Done job")).toBeNull();
        await fireEvent.press(button("Show all (7), Sub-tasks"));
        expect(screen.getByText("Job 8")).toBeOnTheScreen();
    });
});

describe("the head of a task", () => {
    test("the circle closes it, and it can be taken back", async () => {
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await fireEvent.press(
            await screen.findByRole("checkbox", { name: "Close: Order printer paper" })
        );
        await waitFor(() => expect(server.find(1)!.status).toBe("Closed"));
        await screen.findByText("Done: Order printer paper");
        await fireEvent.press(button("Undo"));
        await waitFor(() => expect(server.find(1)!.status).toBe("WIP"));
    });

    test("All details is closed until it is opened, and stays as it was left", async () => {
        const server = full();
        await show(server, <TaskScreen id="1" />);
        await screen.findByRole("button", { name: "All details. Hide" });
        await fireEvent.press(button("All details. Hide"));
        expect(screen.queryByLabelText(/^Priority, /, hidden)).toBeNull();
        expect(choices.get().taskDetails).toBe(false);
        await fireEvent.press(button("All details. Show"));
        expect(screen.getByLabelText(/^Priority, /, hidden)).toBeOnTheScreen();
        expect(choices.get().taskDetails).toBe(true);
    });
});

describe("the circle before a task in a list", () => {
    test("one tap closes it, with Undo", async () => {
        const server = full();
        await show(server, <ProjectScreen id={1} />);
        await screen.findByText("Order printer paper", hidden);
        await fireEvent.press(screen.getByTestId("circle-1", hidden));
        await waitFor(() => expect(server.find(1)!.status).toBe("Closed"));
    });
});

describe("an AI app's question on its task", () => {
    const asked = (taskId: string) => ({
        entry: {
            kind: "question",
            key: "q1",
            at: Date.now(),
            taskId,
            commentId: 1,
            displayId: "KSK-1",
            title: "Order printer paper",
            text: "Which paper width?",
            options: ["80 mm", "58 mm"],
            recommendation: "",
            recommendedOption: null,
            due: null,
            askedBy: null,
            app: "Claude",
        },
        waiting: null,
        refused: false,
        result: null,
    });
    const inbox = (answer: jest.Mock) => {
        const state = {
            requests: [asked("1"), { ...asked("2"), entry: { ...asked("2").entry, key: "q2" } }],
            drafts: {},
            offline: false,
        };
        return {
            subscribe: () => () => {},
            get: () => state,
            refresh: async () => {},
            answer,
        };
    };

    test("only its own is shown, and is answered there", async () => {
        const answer = jest.fn(async () => {});
        await show(full(), <TaskScreen id="1" />, typed(), { inbox: inbox(answer) });
        expect(await screen.findAllByText("Which paper width?", hidden)).toHaveLength(1);
        await fireEvent.press(button("80 mm"));
        // Held for a moment, so that it can be taken back.
        expect(answer).toHaveBeenCalledWith("q1", { choice: "80 mm" }, expect.any(Number));
    });
});
