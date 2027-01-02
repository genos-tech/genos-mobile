/** A project's milestones and running sprint, and a new milestone. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";

import { choices } from "@/features/choices/choices";
import { type DataState, useDataState } from "@/features/data/data";
import { createStore, migrate } from "@/features/offline/store";
import { NewMilestoneScreen } from "@/features/tasks/new-milestone-screen";
import { ProjectScreen } from "@/features/tasks/project-screen";
import { currentSprint, milestonesOf } from "@shared/task-list";
import type { Milestone, Sprint } from "@shared/task-server";

import { nodeDatabase } from "./helpers/node-database";
import { FakeTaskServer, stopTasks, task, testTasks } from "./helpers/tasks";
import { ApiError } from "@shared/api";

const mockPush = jest.fn();
const mockBack = jest.fn();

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
        useIsFocused: () => true,
        useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
    stopTasks();
    choices.close();
});

/** The team's kept choices, as at a start of the app. */
async function start(db: ReturnType<typeof nodeDatabase>) {
    await migrate(db);
    choices.close();
    await choices.open(createStore(db));
}

const day = (from: number) => {
    const at = new Date(Date.now() + from * 86_400_000);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};

function planned() {
    const server = new FakeTaskServer();
    const milestone = (id: number, over: object) => ({
        projectId: 1,
        milestoneId: id,
        taskId: 100 + id,
        status: "Open",
        dueDate: null,
        sprintId: null,
        tasksTotal: 0,
        tasksClosed: 0,
        ...over,
    });
    server.milestones = [
        milestone(1, { title: "Later one", dueDate: day(30) }),
        milestone(2, {
            title: "Demo day",
            status: "WIP",
            dueDate: day(3),
            sprintId: 7,
            tasksTotal: 8,
            tasksClosed: 3,
        }),
        milestone(3, { title: "Shipped", status: "Closed" }),
        milestone(4, { title: "Binned", status: "Deleted" }),
    ];
    server.sprints = [
        { projectId: 1, sprintId: 7, name: "Sprint 7", startDate: day(-3), endDate: day(10) },
        { projectId: 1, sprintId: 8, name: "Sprint 8", startDate: day(11), endDate: day(24) },
    ];
    server.tasks = [
        task(1, { title: "In the demo", milestoneId: 2, sprintId: 7 }),
        task(2, { title: "Alone in the sprint", sprintId: 7, status: "WIP" }),
        task(3, { title: "Some other time" }),
    ];
    return server;
}

async function show(what: React.ReactElement, server = planned(), db = nodeDatabase()) {
    const made = await testTasks(server, db);
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { tasks: made.tasks, files: null },
    } as unknown as DataState);
    await render(what);
    return { ...made, server, db };
}

const hidden = { includeHiddenElements: true };
const part = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const rows = () =>
    screen
        .getAllByRole("button", hidden)
        .map((one) => String(one.props.accessibilityLabel ?? ""))
        .filter((label) => /of \d+ done|closed|Closed/i.test(label));

test("milestones by their due day with their progress, the finished ones behind a row", async () => {
    await show(<ProjectScreen id={1} />);
    await screen.findByText("Some other time", hidden);
    await part("Milestones");
    expect(await screen.findByText("Demo day", hidden)).toBeOnTheScreen();
    expect(rows()).toEqual([
        expect.stringMatching(/^Demo day\. In progress\. 3 of 8 done\. Due /),
        expect.stringMatching(/^Later one\. Open\. 0 of 0 done\. Due /),
        "Closed milestones: 1. Show",
    ]);
    expect(screen.queryByText("Binned", hidden)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: /^Closed milestones: 1/ }));
    expect(screen.getByText("Shipped", hidden)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: /^Demo day/ }));
    expect(mockPush).toHaveBeenLastCalledWith("/task/102");
});

test("the running sprint: its milestones and tasks, and no others", async () => {
    await show(<ProjectScreen id={1} />);
    await screen.findByText("Some other time", hidden);
    await part("Sprint");
    expect(await screen.findByText("Sprint 7", hidden)).toBeOnTheScreen();
    // The sprint as a whole, and its one milestone.
    expect(screen.getAllByText(/3 of 8 done$/, hidden)).toHaveLength(2);
    expect(screen.getByText("In the demo", hidden)).toBeOnTheScreen();
    expect(screen.getByText("Alone in the sprint", hidden)).toBeOnTheScreen();
    expect(screen.queryByText("Some other time", hidden)).toBeNull();
    expect(screen.queryByText("Later one", hidden)).toBeNull();
});

test("kept on the phone: there without a connection", async () => {
    const first = await show(<ProjectScreen id={1} />);
    await screen.findByText("Some other time", hidden);
    await part("Milestones");
    await screen.findByText("Demo day", hidden);
    await screen.unmount();
    first.tasks.stop();
    first.server.up = false;
    await show(<ProjectScreen id={1} />, first.server, first.db);
    expect(await screen.findByText("Demo day", hidden)).toBeOnTheScreen();
});

test("a project opens on the part it was left on, the closed milestones as they were", async () => {
    const db = nodeDatabase();
    await start(db);
    const first = await show(<ProjectScreen id={1} />, planned(), db);
    await screen.findByText("Some other time", hidden);
    await part("Milestones");
    await fireEvent.press(await screen.findByRole("button", { name: /^Closed milestones: 1/ }));
    await screen.unmount();
    first.tasks.stop();

    await start(db);
    await show(<ProjectScreen id={1} />, first.server, db);
    expect(await screen.findByText("Shipped", hidden)).toBeOnTheScreen();
    expect(screen.queryByText("Some other time", hidden)).toBeNull();
});

test("a kept sprint that is over gives the tasks, until the sprint is asked for", async () => {
    const db = nodeDatabase();
    await start(db);
    const first = await show(<ProjectScreen id={1} />, planned(), db);
    await screen.findByText("Some other time", hidden);
    await part("Sprint");
    await screen.unmount();
    first.tasks.stop();

    await start(db);
    first.server.sprints = [
        { projectId: 1, sprintId: 6, name: "Sprint 6", startDate: day(-20), endDate: day(-7) },
    ];
    await show(<ProjectScreen id={1} />, first.server, nodeDatabase());
    expect(await screen.findByText("Some other time", hidden)).toBeOnTheScreen();
    await part("Sprint");
    expect(await screen.findByText("No sprint is running", hidden)).toBeOnTheScreen();
});

test("a sprint the phone has not heard of yet does not move the page under a finger", async () => {
    const db = nodeDatabase();
    await start(db);
    const server = planned();
    server.sprints = [
        { projectId: 1, sprintId: 6, name: "Sprint 6", startDate: day(-20), endDate: day(-7) },
    ];
    const first = await show(<ProjectScreen id={1} />, server, db);
    await screen.findByText("Some other time", hidden);
    await part("Sprint");
    await screen.findByText("No sprint is running", hidden);
    await screen.unmount();
    first.tasks.stop();

    // The device's copy has no sprint; what arrives later does.
    await start(db);
    server.sprints = planned().sprints;
    server.up = false;
    const again = await show(<ProjectScreen id={1} />, server, db);
    expect(await screen.findByText("Some other time", hidden)).toBeOnTheScreen();
    server.up = true;
    await act(async () => void (await again.tasks.refresh("plan:1")));
    await waitFor(() => expect(again.tasks.get("plan:1").value!.sprints).toHaveLength(2));
    expect(screen.getByText("Some other time", hidden)).toBeOnTheScreen();
    expect(screen.queryByText("Sprint 7", hidden)).toBeNull();
});

test("a new milestone is sent, is on the plan, and is opened", async () => {
    const { server, tasks } = await show(<NewMilestoneScreen projectId={1} sprintId={7} />);
    await waitFor(() => expect(tasks.get("plan:1").status).toBe("ready"));
    const create = () => fireEvent.press(screen.getByRole("button", { name: "Create" }));
    await create();
    expect(server.written).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText("Name"), "  Spring release ");
    await act(create);
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(server.written).toEqual([
        {
            path: "/api/v2/milestone/",
            body: { project_id: 1, title: "Spring release", due_date: null, sprint_id: 7 },
        },
    ]);
    expect(mockPush).toHaveBeenLastCalledWith("/task/904");
    expect(tasks.get("plan:1").value!.milestones.map((one) => one.title)).toContain(
        "Spring release"
    );
});

test("at the plan's limit a new milestone says so, as a new task does", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const { server, tasks } = await show(<NewMilestoneScreen projectId={1} sprintId={null} />);
    await waitFor(() => expect(tasks.get("plan:1").status).toBe("ready"));
    server.refuse.set("write /api/v2/milestone/", new ApiError("server", 429, false, false, true));
    await fireEvent.changeText(screen.getByLabelText("Name"), "Spring release");
    await act(() => fireEvent.press(screen.getByRole("button", { name: "Create" })));
    await waitFor(() =>
        expect(alert).toHaveBeenCalledWith(
            "Not created",
            "Not saved. Your plan has no room for more of these. Your text is still here"
        )
    );
    expect(screen.getByLabelText("Name").props.value).toBe("Spring release");
});

test("an answer that was lost does not make a second one", async () => {
    const { server, tasks } = await show(<NewMilestoneScreen projectId={1} sprintId={null} />);
    await waitFor(() => expect(tasks.get("plan:1").status).toBe("ready"));
    server.lose = true;
    await fireEvent.changeText(screen.getByLabelText("Name"), "Spring release");
    await act(() => fireEvent.press(screen.getByRole("button", { name: "Create" })));
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith("/task/904"));
    expect(server.written).toHaveLength(1);
});

test("while the plan cannot be read, trying again makes none", async () => {
    const { server, tasks } = await show(<NewMilestoneScreen projectId={1} sprintId={null} />);
    await waitFor(() => expect(tasks.get("plan:1").status).toBe("ready"));
    const fields = { title: "Spring release", due: null, sprintId: null };
    server.lose = true;
    server.refuse.set("/api/v2/milestone/list/", new ApiError("offline"));
    await act(async () => void (await tasks.addMilestone(1, fields).catch(() => {})));
    await act(async () => void (await tasks.addMilestone(1, fields).catch(() => {})));
    expect(server.written).toHaveLength(1);
    server.refuse.clear();
    await act(async () => expect(await tasks.addMilestone(1, fields)).toBe("904"));
    expect(server.written).toHaveLength(1);
});

test("finished ones are apart, and a sprint runs by its days", () => {
    const one = (id: number, status: string, due: string | null) =>
        ({ id, status, due }) as Milestone;
    const { open, closed } = milestonesOf([
        one(1, "Open", null),
        one(2, "WIP", "2027-02-01"),
        one(3, "Rejected", null),
        one(4, "Pending", "2027-01-01"),
    ]);
    expect(open.map((m) => m.id)).toEqual([4, 2, 1]);
    expect(closed.map((m) => m.id)).toEqual([3]);
    const sprint = (id: number, start: string, end: string, archived = false) =>
        ({ id, start, end, archived }) as Sprint;
    const list = [
        sprint(1, "2027-01-01", "2027-01-14", true),
        sprint(2, "2027-01-01", "2027-01-14"),
        sprint(3, "2027-01-15", "2027-01-28"),
    ];
    const on = (date: string) => currentSprint(list, new Date(`${date}T12:00:00`).getTime())?.id;
    expect([on("2027-01-01"), on("2027-01-14"), on("2027-01-15"), on("2027-02-01")]).toEqual([
        2,
        2,
        3,
        undefined,
    ]);
});

test("a project without sprints shows nothing of them", async () => {
    const server = planned();
    server.sprints = [];
    await show(<ProjectScreen id={1} />, server);
    await screen.findByText("Some other time", hidden);
    expect(screen.getByRole("button", { name: "Milestones" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sprint" })).toBeNull();
});
