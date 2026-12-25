import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import type { ReactNode } from "react";
import { Linking } from "react-native";

import { type DataState, retryData, useDataState } from "@/features/data/data";
import { ProjectScreen } from "@/features/tasks/project-screen";
import { TaskScreen } from "@/features/tasks/task-screen";
import { TasksScreen } from "@/features/tasks/tasks-screen";
import { ApiError } from "@shared/api";

import { title } from "./helpers/task-bars";
import { comment, FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";

const mockPush = jest.fn();
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        router: { push: (path: string) => mockPush(path), navigate: mockPush },
        useRouter: () => ({ push: mockPush }),
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Color: {},
    };
});
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
jest.mock("@/features/capture/use-capture", () => ({ useCapture: () => null }));

beforeEach(() => jest.clearAllMocks());
afterEach(stopTasks);

async function show(server: FakeTaskServer, what: ReactNode) {
    const made = await testTasks(server);
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { tasks: made.tasks, files: null, outgoing: null },
    } as unknown as DataState);
    await render(<>{what}</>);
    return made;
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
        }),
        task(2, { title: "Print tickets", dueDate: day(0) }),
        task(3, { title: "Label the keys", projectId: 2, priority: null }),
        task(4, { title: "Old paper", status: "Closed", assigneeId: "ben", assigneeName: "Ben" }),
        task(5, { title: "Paper for guests", assigneeId: "ben", assigneeName: "Ben" }),
        task(6, { title: "Cut the paper", parentTaskId: 5, status: "Blocked" }),
    ];
    return server;
}

describe("the tab", () => {
    test("my tasks by day, each with one name that says it all", async () => {
        await show(full(), <TasksScreen />);
        await screen.findByText("Print tickets");
        expect(headers()).toEqual(["Late, 1", "Today, 1", "No due date, 2"]);
        expect(
            button("Order printer paper. WIP. KSK-1. Due 2 days late. Priority High. Kiosk launch")
        ).toBeOnTheScreen();
        expect(button("Label the keys. Open. KSK-3. Front desk")).toBeOnTheScreen();
        await fireEvent.press(button(/^Print tickets/));
        expect(mockPush).toHaveBeenCalledWith("/task/2");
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

    test("a search finds everybody's tasks and the projects", async () => {
        const server = full();
        server.projects.push({ projectId: 3, projectName: "Paper shop", isJoined: true });
        await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        await type("paper");
        // What the device has is there before the server answers.
        expect(screen.getByText("Order printer paper")).toBeOnTheScreen();
        expect(await screen.findByText("Old paper")).toBeOnTheScreen();
        expect(screen.getByText("Paper shop")).toBeOnTheScreen();
        expect(screen.queryByText("My tasks")).toBeNull();
        await type("nothing like it");
        expect(await screen.findByText("No tasks found")).toBeOnTheScreen();
        await type("");
        expect(screen.getByText("My tasks")).toBeOnTheScreen();
    });

    test("without a connection the device is searched, and it says so", async () => {
        const server = full();
        const { tasks } = await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        server.up = false;
        await act(() => tasks.onOffline());
        expect(screen.getByText(/^Offline\. Tasks as of /)).toBeOnTheScreen();
        await type("paper");
        expect(
            await screen.findByText(/^Offline\. Only the tasks on this iPhone/)
        ).toBeOnTheScreen();
        expect(screen.getByText("Order printer paper")).toBeOnTheScreen();
        expect(screen.queryByText("Old paper")).toBeNull();
    });

    test("back online, the same search is asked again", async () => {
        const server = full();
        const { tasks } = await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        server.up = false;
        await act(async () => tasks.onOffline());
        await type("paper");
        expect(await screen.findByText(/^Offline\. Only the tasks/)).toBeOnTheScreen();
        server.up = true;
        await act(async () => void tasks.onConnected());
        expect(await screen.findByText("Old paper")).toBeOnTheScreen();
        expect(screen.queryByText(/^Offline/)).toBeNull();
    });

    test("words in another order still find what is on the device", async () => {
        await show(full(), <TasksScreen />);
        await screen.findByText("Print tickets");
        await type("paper order");
        await act(async () => new Promise((done) => setTimeout(done, 400)));
        expect(screen.getByText("Order printer paper")).toBeOnTheScreen();
    });

    test("a project that is found does not hide that the tasks could not be", async () => {
        const server = full();
        await show(server, <TasksScreen />);
        await screen.findByText("Print tickets");
        server.refuse.set("search/tasks/", new ApiError("server", 500));
        await type("kiosk");
        expect(await screen.findByText("Couldn’t load the tasks")).toBeOnTheScreen();
        expect(button(/^Kiosk launch/)).toBeOnTheScreen();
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
        expect(headers()).toEqual(["Open, 2", "WIP, 1"]);
        expect(
            button("Paper for guests. Open. KSK-5. Priority Normal. Ben. 1 sub-task")
        ).toBeOnTheScreen();
        expect(screen.queryByText("Cut the paper")).toBeNull();
    });

    test("a filter looks at every level", async () => {
        await show(full(), <ProjectScreen id={1} />);
        await screen.findByText("Print tickets");
        await fireEvent.press(screen.getByRole("menuitem", { name: "Assigned to me" }));
        expect(headers()).toEqual(["Open, 1", "WIP, 1", "Blocked, 1"]);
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

    test("everything about it", async () => {
        await show(detailed(), <TaskScreen id="5" />);
        expect(await screen.findByText("Paper for guests")).toBeOnTheScreen();
        expect(title.now).toBe("KSK-5");
        for (const name of [
            "Assignee, Ben",
            "Due date, None",
            "Priority, Normal",
            "Sub-tasks, 0/1",
            "Comments, 2",
        ]) {
            expect(screen.getByLabelText(name)).toBeOnTheScreen();
        }
        expect(screen.getByText("What it is about")).toBeOnTheScreen();
        expect(screen.getByText("Comment 32")).toBeOnTheScreen();
        // The description is written in a web part that is not there yet.
        expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
    });

    test("what it names opens", async () => {
        const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
        await show(detailed(), <TaskScreen id="5" />);
        await screen.findByText("Paper for guests");
        await fireEvent.press(button("Milestone, Opening day"));
        await fireEvent.press(button("Project, Kiosk launch"));
        await fireEvent.press(button(/^Cut the paper/));
        expect(mockPush.mock.calls.flat()).toEqual(["/task/90", "/project/1", "/task/6"]);
        await fireEvent.press(button("Pictures"));
        expect(openURL).toHaveBeenLastCalledWith("https://example.com/a");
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
