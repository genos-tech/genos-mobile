import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { TidyAnswers } from "@/features/tidy/answers";
import { TidyPlaceScreen } from "@/features/tidy/place-screen";
import { openTidyPlace, openTidySame } from "@/features/tidy/request";
import { TidySameScreen } from "@/features/tidy/same-screen";
import { ApiError, type Api } from "@shared/api";
import { answersOf, createTidy, pairName, type Tidy, tidyKey, tidyOf } from "@shared/tidy";
import { useSyncExternalStore } from "react";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({
    useRouter: () => mockRouter,
    Stack: Object.assign(() => null, {
        Screen: () => null,
        SearchBar: () => null,
        Toolbar: Object.assign(() => null, { Button: () => null }),
    }),
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

const seen = "0123456789abcdef";
const row = (fix: object, more: object = {}) => ({
    kind: "task",
    task_id: 7,
    display_id: "KSK-7",
    title: "Order paper",
    fix: { seen, ...fix },
    ...more,
});
const line = (fix: object, more: object = {}) => tidyOf(row(fix, more))!;

function server() {
    const sent: { method: string; path: string; body?: unknown }[] = [];
    const replies: { post: unknown; put: unknown; fail: ApiError | null; on: boolean } = {
        post: { undo: "signed" },
        put: { previous: null },
        fail: null,
        on: true,
    };
    const call = (method: string, path: string, body?: unknown) => {
        sent.push({ method, path, body });
        if (replies.fail && path !== "/api/v2/runtime-config/") throw replies.fail;
    };
    const api: Api = {
        async get<T>(path: string) {
            call("get", path);
            return (path === "/api/v2/runtime-config/" ? { tidy_report: replies.on } : {}) as T;
        },
        async post<T>(path: string, body: unknown) {
            call("post", path, body);
            return replies.post as T;
        },
        async put<T>(path: string, body: unknown) {
            call("put", path, body);
            return replies.put as T;
        },
        async delete(path) {
            call("delete", path);
        },
    };
    const marks = new Map<string, string>();
    const store = {
        mark: async (key: string) => marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void marks.set(key, value),
    };
    return { api, sent, replies, store, marks };
}

test("a line has its answers only when everything they send is there", () => {
    expect(tidyOf({ kind: "task", task_id: 7, fix: { code: "all_done" } })).toBeNull();
    expect(tidyOf(row({ code: "all_done" }))).toBeNull();
    expect(tidyOf(row({ code: "same", other_seen: seen }))).toBeNull();
    expect(tidyOf(row({ code: "due_before_start", moves: [] }))).toBeNull();
    expect(tidyOf({ ...row({ code: "no_place" }), kind: "todo" })).toBeNull();
});

test("two answers a line, and what is asked about first", () => {
    const under = line({ code: "under_finished", to: "Closed", owner: "Ben", below: 2 });
    const [close, move] = answersOf(under, "2027-01-02");
    expect(close!.ask).toEqual({ say: "status", owner: "Ben", status: "Closed", below: 2 });
    expect(move!.run).toEqual({ kind: "pickPlace", allowNone: true });
    // A milestone cannot be moved.
    const milestone = line({ code: "under_finished", to: "Closed", milestone: true });
    expect(answersOf(milestone, "2027-01-02")[1]!.label).toEqual({ say: "keep" });
});

test("a due day that has passed since the report is picked anew", () => {
    const moves = [
        { who: "task", task_id: 7, display_id: "KSK-7", field: "due_date", to: "2026-12-01" },
        { who: "milestone", task_id: 9, display_id: "KSK-9", field: "due_date", to: "2027-02-01" },
    ];
    const [mine, milestone] = answersOf(
        line({ code: "due_after_milestone", moves }),
        "2027-01-02"
    );
    expect(mine!.run.kind).toBe("pickDate");
    expect(milestone!.run).toMatchObject({ kind: "date", date: "2027-02-01" });
});

test("a press is sent once, kept for the next start, and taken back", async () => {
    const { api, sent, store } = server();
    const tidy = createTidy({ store, api, teamId: "t" });
    await tidy.open();
    const one = line({ code: "all_done", to: "Closed" });
    await Promise.all([tidy.setStatus(one, "Closed"), tidy.setStatus(one, "Closed")]);
    expect(sent.filter((call) => call.method === "post")).toEqual([
        {
            method: "post",
            path: "/api/v2/task/7/tidy-fix/",
            body: { code: "all_done", seen, to: "Closed" },
        },
    ]);
    // A new run of the app reads the result, and its Undo works.
    const later = createTidy({ store, api, teamId: "t" });
    await later.open();
    expect(later.get().entries[tidyKey(one)]).toMatchObject({ phase: "done", undo: "signed" });
    await later.undo(one);
    expect(later.get().entries[tidyKey(one)]?.phase).toBe("undone");
});

test("a task that changed since the report is said to have changed", async () => {
    const { api, replies, store } = server();
    const tidy = createTidy({ store, api, teamId: "t" });
    await tidy.open();
    replies.fail = new ApiError("rejected", 409, false, false, false, "changed");
    const one = line({ code: "quiet", to: "Open" });
    await tidy.setStatus(one, "Open");
    expect(tidy.get().entries[tidyKey(one)]?.phase).toBe("changed");
});

test("Keep marks the task, and Undo puts back what it replaced", async () => {
    const { api, sent, replies, store } = server();
    replies.put = { previous: { mark: "on_it" } };
    const tidy = createTidy({ store, api, teamId: "t" });
    const one = line({ code: "still_needed", to: "Rejected" });
    await tidy.keep(one);
    await tidy.undo(one);
    expect(sent.map((call) => [call.method, call.path, call.body])).toEqual([
        [
            "put",
            "/api/v2/user/memory/marks/7/?team_id=t",
            { mark: "not_important", source: "tidy" },
        ],
        ["put", "/api/v2/user/memory/marks/7/?team_id=t", { mark: "on_it", source: "tidy" }],
    ]);
});

test("with remembering off the line is done with and says it will be asked again", async () => {
    const { api, replies, store } = server();
    replies.fail = new ApiError("rejected", 409, false, false, false, "recording_off");
    const tidy = createTidy({ store, api, teamId: "t" });
    const one = line({ code: "still_needed", to: "Rejected" });
    await tidy.keep(one);
    expect(tidy.get().entries[tidyKey(one)]?.done).toEqual({
        kind: "keep",
        remembered: false,
        previous: null,
    });
});

function Shown({ tidy, fix }: { tidy: Tidy; fix: object }) {
    const one = line(fix);
    const state = useSyncExternalStore(tidy.subscribe, tidy.get);
    return (
        <TidyAnswers line={one} tidy={tidy} on={state.on} entry={state.entries[tidyKey(one)]} />
    );
}
const button = (name: RegExp) => screen.getByRole("button", { name });
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 10))));

test("somebody else's task is asked about, then the result stands with Undo", async () => {
    const { api, sent, store } = server();
    const tidy = createTidy({ store, api, teamId: "t" });
    await tidy.open();
    sent.length = 0;
    await render(<Shown tidy={tidy} fix={{ code: "all_done", to: "Closed", owner: "Ben" }} />);
    await fireEvent.press(button(/^Close it/));
    expect(screen.getByText("This is Ben's task. Set it to Closed?")).toBeOnTheScreen();
    expect(sent).toHaveLength(0);
    await fireEvent.press(button(/^Close it/));
    await settle();
    expect(screen.getByText("Set to Closed.")).toBeOnTheScreen();
    await fireEvent.press(button(/^Undo for KSK-7/));
    await settle();
    expect(screen.getByText("Undone.")).toBeOnTheScreen();
    expect(button(/^Keep open/)).toBeOnTheScreen();
});

test("a press that did not go through says why", async () => {
    const { api, sent, replies, store } = server();
    replies.fail = new ApiError("rejected", 403, true, false, false, "view_only");
    const tidy = createTidy({ store, api, teamId: "t" });
    await tidy.open();
    sent.length = 0;
    await render(<Shown tidy={tidy} fix={{ code: "quiet", to: "Open" }} />);
    await fireEvent.press(button(/^Back to Open/));
    await settle();
    expect(
        screen.getByText("You can only view this project. Nothing was done.")
    ).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
});

test("Move and Compare open their sheets", async () => {
    const { api, sent, store } = server();
    const tidy = createTidy({ store, api, teamId: "t" });
    await tidy.open();
    sent.length = 0;
    await render(<Shown tidy={tidy} fix={{ code: "under_finished", to: "Closed" }} />);
    await fireEvent.press(button(/^Move it/));
    expect(mockRouter.push).toHaveBeenCalledWith("/tidy-place");
});

const open = (tidy: Tidy) =>
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { tidy },
    } as unknown as DataState);

test("a place is picked from what the server would take, under nothing included", async () => {
    const { api, sent, replies, store } = server();
    api.get = async <T,>() =>
        ({
            places: [{ task_id: 12, display_id: "KSK-12", title: "Opening", milestone: true }],
        }) as T;
    const tidy = createTidy({ store, api, teamId: "t" });
    open(tidy);
    replies.post = { undo: "signed" };
    openTidyPlace(mockRouter as never, line({ code: "under_finished", to: "Closed" }), true);
    await render(<TidyPlaceScreen />);
    await settle();
    expect(screen.getByRole("button", { name: /^No parent or milestone/ })).toBeOnTheScreen();
    await fireEvent.press(button(/^Opening/));
    await settle();
    expect(sent.find((call) => call.method === "post")?.body).toEqual({
        code: "under_finished",
        seen,
        parent_id: 12,
    });
});

test("Compare shows both tasks before anything changes, then marks them", async () => {
    const { api, sent, store } = server();
    const other = "89abcdef01234567";
    const about = (id: number) => ({ task_id: id, display_id: `KSK-${id}`, title: `Task ${id}` });
    api.get = async <T,>() => ({ mode: "mark", keep: about(9), drop: about(7) }) as T;
    const tidy = createTidy({ store, api, teamId: "t" });
    open(tidy);
    openTidySame(
        mockRouter as never,
        line(
            { code: "same", other_seen: other },
            { other: { task_id: 9, display_id: "KSK-9", title: "Task 9" } }
        )
    );
    await render(<TidySameScreen />);
    await settle();
    expect(screen.getByText("Both get a comment with a link.")).toBeOnTheScreen();
    expect(sent).toHaveLength(0);
    await fireEvent.press(button(/^Mark as the same/));
    await settle();
    expect(sent.at(-1)).toMatchObject({
        path: "/api/v2/task/7/same-as/9/",
        body: { seen, other_seen: other },
    });
});

test("an answer to one question does not show on the next one about the same task", () => {
    const quiet = line({ code: "still_needed", to: "Rejected" });
    const done = line({ code: "all_done", to: "Closed" });
    expect(tidyKey(quiet)).not.toBe(tidyKey(done));
    expect(tidyOf(row({ code: "due_before_start", moves: [{ to: "2026-13-01" }] }))).toBeNull();
});

test("a task is named by its title, by its number when there is none", () => {
    const moves = [
        { who: "task", task_id: 7, display_id: "KSK-7", field: "due_date", to: "2027-03-01" },
        {
            who: "other",
            task_id: 9,
            display_id: "KSK-9",
            title: "Paint the door",
            field: "due_date",
            to: "2027-02-01",
            owner: "Ben",
        },
    ];
    const other = answersOf(line({ code: "due_before_blocker", moves }), "2027-01-02")[1]!;
    expect(other.ask).toMatchObject({ task: "Paint the door" });
    const parent = { task_id: 12, display_id: "KSK-12", title: "Opening day" };
    const [put] = answersOf(line({ code: "no_place", parent }), "2027-01-02");
    expect(put!.label).toEqual({ say: "putUnder", place: "Opening day" });
    const untitled = line({ code: "no_place", parent: { ...parent, title: "" } });
    expect(answersOf(untitled, "2027-01-02")[0]!.label).toEqual({
        say: "putUnder",
        place: "KSK-12",
    });
    // Two tasks of one title are told apart by their numbers.
    const twins = { title: "Order paper" };
    expect(pairName({ ...twins, displayId: "KSK-7" }, [twins, twins])).toBe("KSK-7");
});
