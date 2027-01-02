import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { ActionSheetIOS, Alert, FlatList, View } from "react-native";

import { choices } from "@/features/choices/choices";
import { type DataState, retryData, useDataState } from "@/features/data/data";
import { MoveFolderScreen } from "@/features/notes/move-folder-screen";
import { NotesScreen } from "@/features/notes/notes-screen";
import { SectionScreen } from "@/features/notes/section-screen";
import { ApiError } from "@shared/api";
import type { Found } from "@shared/find";
import type { NoteLists, NoteRow } from "@shared/notes";

import { title } from "./helpers/task-bars";

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        router: {
            push: (path: string) => mockPush(path),
            navigate: mockPush,
            back: () => mockBack(),
        },
        useRouter: () => ({ push: mockPush }),
        useNavigation: () => ({
            isFocused: () => true,
            getState: () => undefined,
            dispatch: jest.fn(),
            goBack: jest.fn(),
        }),
        useLocalSearchParams: () => mockParams,
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/capture/use-capture", () => ({ useCapture: () => null }));

const at = new Date().setMinutes(10, 0, 0);
const note = (id: string, name: string, over: Partial<NoteRow> = {}): NoteRow => ({
    id,
    kind: "personal",
    section: "mine",
    title: name,
    folder: null,
    parent: null,
    place: "",
    at,
    ...over,
});
const script = note("1", "Demo script");
const visit = note("2", "Lindholm visit", { folder: 1, place: "Visits" });
const decision = note("5", "Decision", { kind: "task", section: "task", place: "KSK-214 Hours" });
const lists: NoteLists = {
    notes: [
        script,
        visit,
        note("3", "Questions", { folder: 1, place: "Visits", parent: "2" }),
        note("4", "", {}),
        decision,
    ],
    folders: [{ id: 1, section: "mine", name: "Visits", parent: null }],
    recent: [decision, visit, script],
};

/** What the person starred, as the search has it too. */
let starred: Found[] = [];
/** What the server has when the lists are read anew: null is what the screen shows. */
let server: NoteLists | null | "no answer" = null;
const does = {
    create: jest.fn(async () => {}),
    rename: jest.fn(async () => {}),
    move: jest.fn(async () => {}),
    remove: jest.fn(async () => {}),
    newNote: jest.fn(async () => "41"),
    star: jest.fn(async () => {}),
};

beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    starred = [];
    server = null;
});

async function show(
    what: ReactNode,
    value: NoteLists | null,
    { status = value ? "ready" : "loading", offline = false } = {}
) {
    const page = { status, value, asOf: value && at };
    const notes = {
        get: () => page,
        isOffline: () => offline,
        subscribe: () => () => {},
        watch: jest.fn(() => () => {}),
        refresh: jest.fn(async () => {}),
        retry: jest.fn(async () => {}),
        anew: jest.fn(async () => (server === "no answer" ? null : (server ?? value))),
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            notes,
            noteFolders: does,
            find: {
                favorites: {
                    get: () => starred,
                    subscribe: () => () => {},
                    open: jest.fn(async () => {}),
                    refresh: jest.fn(async () => {}),
                },
            },
        },
    } as unknown as DataState);
    await render(<>{what}</>);
    return notes;
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** The rows, without the buttons of the bar. */
const rows = () =>
    screen
        .getAllByRole("button")
        .map((one) => String(one.props.accessibilityLabel))
        .filter((name) => !/^(More|New note or folder)$/.test(name));

describe("the tab", () => {
    test("the ones opened last, then where the notes are", async () => {
        const notes = await show(<NotesScreen />, lists);
        expect(notes.watch).toHaveBeenCalled();
        expect(rows().filter((name) => !/Account|capture|Genos|^Search$/.test(name))).toEqual([
            expect.stringMatching(/^Decision\. KSK-214 Hours\. \d+:10/),
            expect.stringMatching(/^Lindholm visit\. Visits\. /),
            // It is in no folder, so its section says where it is.
            expect.stringMatching(/^Demo script\. My Notes\. /),
            "Decisions",
            "My Notes, 4 notes",
            "Task Notes, 1 note",
        ]);
        await fireEvent.press(button("Decisions"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/decisions");
        await fireEvent.press(button("Task Notes, 1 note"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/task");
        await fireEvent.press(button(/^Decision\./));
        expect(mockPush).toHaveBeenLastCalledWith("/note/5?kind=task");
    });

    test("every group has its own heading, with and without favorites", async () => {
        // Every heading and row, in the order they are drawn.
        const headings = () =>
            screen
                .getAllByRole("header")
                .map((one) => String(one.props.accessibilityLabel ?? one.props.children));
        await show(<NotesScreen />, lists);
        expect(headings()).toEqual([
            expect.stringMatching(/Recent/),
            expect.stringMatching(/Browse/),
        ]);
        await screen.unmount();
        starred = [{ kind: "folder", id: "1", section: "mine", title: "Visits" }];
        await show(<NotesScreen />, lists);
        expect(headings()).toEqual([
            expect.stringMatching(/Recent/),
            expect.stringMatching(/Favorites/),
            expect.stringMatching(/Browse/),
        ]);
    });

    test("without a single note it says so and makes the first one", async () => {
        const none = { ...lists, notes: [], recent: [] };
        await show(<NotesScreen />, { ...none, folders: [] });
        // Nothing to browse: no rows of empty folders.
        expect(screen.queryByRole("button", { name: /Notes, 0/ })).toBeNull();
        expect(screen.getByText("No notes yet")).toBeOnTheScreen();
        await fireEvent.press(button("New note"));
        await waitFor(() => expect(does.newNote).toHaveBeenCalled());
        await screen.unmount();
        // A folder with nothing in it is still reached through its section.
        await show(<NotesScreen />, none);
        expect(button("My Notes, 0 notes")).toBeOnTheScreen();
        expect(screen.getByText("No notes yet")).toBeOnTheScreen();
        await screen.unmount();
        await show(<NotesScreen />, lists);
        expect(screen.queryByText("No notes yet")).toBeNull();
    });

    test("loading, then failed with another try", async () => {
        await show(<NotesScreen />, null);
        expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
        const notes = await show(<NotesScreen />, null, { status: "failed" });
        await fireEvent.press(button("Try again"));
        expect(notes.retry).toHaveBeenCalled();
        expect(retryData).not.toHaveBeenCalled();
    });

    test("offline, it says from when the lists are", async () => {
        await show(<NotesScreen />, lists, { offline: true });
        expect(screen.getByText(/^Offline\. Notes as of \d+:10/)).toBeOnTheScreen();
        expect(screen.getByText("Demo script")).toBeOnTheScreen();
    });
});

describe("a section", () => {
    test("its folders, then the notes that are in none", async () => {
        mockParams = { section: "mine" };
        await show(<SectionScreen />, lists);
        expect(title.now).toBe("My Notes");
        expect(rows()).toEqual([
            "Visits, 2 notes",
            expect.stringMatching(/^Demo script\. \d+:10/),
            expect.stringMatching(/^Untitled\. /),
        ]);
        await fireEvent.press(button("Visits, 2 notes"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/mine?folder=1");
    });

    test("a folder, with a note below the one it belongs to", async () => {
        mockParams = { section: "mine", folder: "1" };
        await show(<SectionScreen />, lists);
        expect(title.now).toBe("Visits");
        expect(rows()).toEqual([
            expect.stringMatching(/^Lindholm visit\. \d+:10/),
            expect.stringMatching(/^Questions\. Sub-note\. \d+:10/),
        ]);
    });

    test("task notes say which task", async () => {
        mockParams = { section: "task" };
        await show(<SectionScreen />, lists);
        expect(button(/^Decision\. KSK-214 Hours/)).toBeOnTheScreen();
    });

    test.each([
        [{ section: "team" }, "No notes here"],
        [{ section: "mine", folder: "77" }, "This folder isn’t available"],
        [{ section: "elsewhere" }, "Not found"],
    ])("%j", async (params, says) => {
        mockParams = params as unknown as Record<string, string>;
        await show(<SectionScreen />, lists);
        expect(screen.getByText(says)).toBeOnTheScreen();
    });
});

const item = (name: string) => screen.getByRole("menuitem", { name });
/** What a screen reader can do with a row, besides opening it. */
const spoken = (name: RegExp) =>
    button(name).props.accessibilityActions.map((one: { label: string }) => one.label);
const does_ = (name: RegExp, label: string) =>
    act(async () => {
        const row = button(name);
        const action = row.props.accessibilityActions.find(
            (one: { label: string }) => one.label === label
        );
        row.props.onAccessibilityAction({ nativeEvent: { actionName: action.name } });
    });
/** Types into the system's own question and taps the button that keeps it. */
function answerPrompt(name: string) {
    return jest.spyOn(Alert, "prompt").mockImplementation((_title, _message, buttons) => {
        (buttons as { onPress?: (text: string) => void }[])[1]!.onPress!(name);
    });
}

describe("new, and what is done with a folder", () => {
    test("a new note from the tab opens in the editor", async () => {
        await show(<NotesScreen />, lists);
        await fireEvent.press(item("New note"));
        expect(does.newNote).toHaveBeenCalledWith("Untitled", null);
        expect(mockPush).toHaveBeenLastCalledWith("/note/41?kind=personal");
    });

    test("a new note and folder land where the person is", async () => {
        mockParams = { section: "mine", folder: "1" };
        await show(<SectionScreen />, lists);
        await fireEvent.press(item("New note"));
        expect(does.newNote).toHaveBeenCalledWith("Untitled", 1);
        answerPrompt("  Flights  ");
        await fireEvent.press(item("New folder"));
        expect(does.create).toHaveBeenCalledWith("mine", "Flights", 1, null);
    });

    test("a team folder at the top asks who can open it; a team's top takes no note", async () => {
        mockParams = { section: "team" };
        await show(<SectionScreen />, lists);
        expect(screen.queryByRole("menuitem", { name: "New note" })).toBeNull();
        answerPrompt("Design");
        const sheet = jest
            .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
            .mockImplementation((_options, choose) => choose(1));
        await fireEvent.press(item("New folder"));
        expect(sheet.mock.calls[0]![0].options).toEqual([
            "Everyone in the team",
            "Only me, for now",
            "Cancel",
        ]);
        expect(does.create).toHaveBeenCalledWith("team", "Design", null, "private");
    });

    test("a failure says so and can be tried again", async () => {
        await show(<NotesScreen />, lists);
        does.newNote.mockRejectedValueOnce(new ApiError("offline"));
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await fireEvent.press(item("New note"));
        const [message, , buttons] = alert.mock.calls[0]!;
        expect(message).toBe("You’re offline. Try again when you’re connected.");
        await act(async () => buttons![1]!.onPress!());
        expect(mockPush).toHaveBeenLastCalledWith("/note/41?kind=personal");
    });

    test("a folder's menu renames, moves and deletes; deleting says what goes", async () => {
        mockParams = { section: "mine", folder: "1" };
        await show(<SectionScreen />, lists);
        answerPrompt("Trips");
        await fireEvent.press(item("Rename folder"));
        expect(does.rename).toHaveBeenCalledWith(lists.folders[0], "Trips");
        await fireEvent.press(item("Move folder"));
        expect(mockPush).toHaveBeenLastCalledWith("/move-folder?id=1");
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await fireEvent.press(item("Delete folder"));
        expect(does.remove).not.toHaveBeenCalled();
        const [heading, body, buttons] = alert.mock.calls[0]!;
        expect(heading).toBe("Delete “Visits”?");
        expect(body).toContain("2 notes, 0 folders");
        await act(async () => buttons![1]!.onPress!());
        expect(does.remove).toHaveBeenCalledWith(lists.folders[0]);
        expect(mockBack).toHaveBeenCalled();
    });

    test("a held folder offers the same; a reader of a team folder only its star", async () => {
        const team = { id: 8, section: "team" as const, name: "Manuals", parent: null, role: 3 };
        await show(<SectionScreen />, { ...lists, folders: [...lists.folders, team] });
        mockParams = { section: "mine" };
        await show(<SectionScreen />, lists);
        expect(spoken(/^Visits, /)).toEqual([
            "Add to Favorites",
            "Rename folder",
            "Move folder",
            "Delete folder",
        ]);
        mockParams = { section: "team" };
        await show(<SectionScreen />, { ...lists, folders: [team] });
        expect(spoken(/^Manuals, /)).toEqual(["Add to Favorites"]);
    });
});

describe("a folder is read anew before it is deleted", () => {
    const later = note("7", "Added on the web", { folder: 1, place: "Visits" });
    const more = { ...lists, notes: [...lists.notes, later] };
    const open = async (offline = false) => {
        mockParams = { section: "mine", folder: "1" };
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await show(<SectionScreen />, lists, { offline });
        return alert;
    };
    const press = (alert: jest.SpyInstance, call = 0, at = 1) =>
        act(async () => alert.mock.calls[call]![2]![at].onPress!());

    test("a note added on the web is counted", async () => {
        server = more;
        const alert = await open();
        await fireEvent.press(item("Delete folder"));
        expect(alert.mock.calls[0]![1]).toContain("3 notes, 0 folders");
    });

    test("one added while the question stands: it is asked again, with the new count", async () => {
        const alert = await open();
        await fireEvent.press(item("Delete folder"));
        server = more;
        await press(alert);
        expect(does.remove).not.toHaveBeenCalled();
        expect(alert.mock.calls[1]![1]).toContain("3 notes, 0 folders");
        await press(alert, 1);
        expect(does.remove).toHaveBeenCalledTimes(1);
    });

    test("no answer from the server: nothing is asked and nothing deleted", async () => {
        server = "no answer";
        const alert = await open();
        await fireEvent.press(item("Delete folder"));
        expect(alert.mock.calls.map(([title]) => title)).toEqual([
            "You’re offline. Try again when you’re connected.",
        ]);
        expect(does.remove).not.toHaveBeenCalled();
    });

    test("without a connection the delete is not offered", async () => {
        await open(true);
        expect(screen.queryByRole("menuitem", { name: "Delete folder" })).toBeNull();
        expect(item("Rename folder")).toBeOnTheScreen();
    });

    test("one that is gone on the server is not asked about", async () => {
        server = { ...lists, folders: [] };
        const alert = await open();
        await fireEvent.press(item("Delete folder"));
        expect(alert).not.toHaveBeenCalled();
        expect(mockBack).toHaveBeenCalled();
    });
});

describe("favorites", () => {
    test("a starred note stands there and not among the recent ones, and can be taken away", async () => {
        starred = [
            { kind: "note", id: "1", noteKind: "personal", title: "Old name", place: "" },
            { kind: "folder", id: "1", section: "mine", title: "Visits" },
            { kind: "folder", id: "99", section: "mine", title: "Deleted" },
        ];
        await show(<NotesScreen />, lists);
        expect(screen.getByRole("header", { name: /Favorites/ })).toBeOnTheScreen();
        const named = rows().filter((name) => /^(Visits, |Demo script)/.test(name));
        // Once each: "Demo script" was also opened lately.
        expect(named).toEqual([
            "Visits, 2 notes",
            expect.stringMatching(/^Demo script\. My Notes/),
        ]);
        expect(screen.queryByText("Deleted")).toBeNull();
        await does_(/^Visits, /, "Remove from Favorites");
        expect(does.star).toHaveBeenCalledWith({ kind: "folder", id: "1" }, false);
    });

    test("a held note can be starred", async () => {
        await show(<NotesScreen />, lists);
        await does_(/^Decision\./, "Add to Favorites");
        expect(does.star).toHaveBeenCalledWith({ kind: "note", id: "5", noteKind: "task" }, true);
    });
});

test("the move sheet ticks where the folder is, and moves it to what is tapped", async () => {
    mockParams = { id: "2" };
    const folders = [
        { id: 1, section: "mine" as const, name: "Visits", parent: null },
        { id: 2, section: "mine" as const, name: "Spring", parent: 1 },
    ];
    await show(<MoveFolderScreen />, { ...lists, folders });
    expect(button("Visits")).toBeSelected();
    expect(screen.queryByRole("button", { name: "Spring" })).toBeNull();
    await fireEvent.press(button("My Notes"));
    expect(does.move).toHaveBeenCalledWith(folders[1], null);
    expect(mockBack).toHaveBeenCalled();
});

test("a star taken by the server stays, also when the list cannot be read after it", async () => {
    mockParams = { section: "mine" };
    await show(<SectionScreen />, lists);
    await does_(/^Visits, /, "Add to Favorites");
    expect(spoken(/^Visits, /)[0]).toBe("Remove from Favorites");
    expect(does.star).toHaveBeenCalledTimes(1);
});

test("a star in a folder that another team shared", async () => {
    mockParams = { section: "team", folder: "8" };
    const shared = { id: 8, section: "team" as const, name: "Theirs", parent: null, role: 2 };
    await show(<SectionScreen />, {
        notes: [note("9", "Their note", { section: "team", folder: 8 })],
        folders: [{ ...shared, external: true }],
        recent: [],
    });
    await does_(/^Their note/, "Add to Favorites");
    expect(does.star).toHaveBeenLastCalledWith(
        { kind: "note", id: "9", noteKind: "personal" },
        true
    );
    expect(spoken(/^Their note/)[0]).toBe("Remove from Favorites");
});

describe("a long list of the tab", () => {
    const many = Array.from({ length: 8 }, (_, i) => note(`${20 + i}`, `Note ${i + 1}`));
    const opened = Array.from({ length: 8 }, (_, i) => note(`${40 + i}`, `Note ${i + 9}`));
    const long: NoteLists = { notes: [...many, ...opened], folders: [], recent: opened };
    const star = (count: number): Found[] =>
        many.slice(0, count).map(({ id, title: name }) => ({
            kind: "note",
            id,
            noteKind: "personal",
            title: name,
            place: "",
        }));
    const drawn = () => screen.queryAllByRole("button", { name: /^Note \d/ }).length;
    afterEach(() => choices.close());

    test("shows five of each, and each opens and closes on its own", async () => {
        starred = star(7);
        await show(<NotesScreen />, long);
        expect(drawn()).toBe(10);
        const favorites = () => button(/, Favorites$/);
        const recent = () => button(/, Recent$/);
        expect(favorites()).toHaveAccessibleName("Show all (7), Favorites");
        expect(favorites()).toBeCollapsed();
        expect(recent()).toHaveAccessibleName("Show all (8), Recent");

        await fireEvent.press(favorites());
        expect(drawn()).toBe(12);
        expect(favorites()).toHaveAccessibleName("Show less, Favorites");
        expect(favorites()).toBeExpanded();
        expect(recent()).toBeCollapsed();
        expect(choices.get().notesAll).toEqual({ favorites: true, recent: false });

        // Drawn anew, as after another start: the choice is as it was left.
        await screen.unmount();
        await show(<NotesScreen />, long, { offline: true });
        expect(favorites()).toBeExpanded();
        await fireEvent.press(favorites());
        expect(drawn()).toBe(10);
        await fireEvent.press(recent());
        expect(drawn()).toBe(13);
    });

    test.each([
        ["off the screen", -300, 1],
        ["still on the screen", 500, 0],
    ])("closed with its row %s, the list is scrolled %s times", async (_, y, times) => {
        const scroll = jest
            .spyOn(FlatList.prototype, "scrollToIndex")
            .mockImplementation(() => {});
        const measure = jest.fn((done: (x: number, y: number) => void) => done(0, y));
        jest.spyOn(View.prototype as never, "measureInWindow" as never).mockImplementation(
            measure as never
        );
        jest.spyOn(global, "requestAnimationFrame").mockImplementation((run) => {
            run(0);
            return 0;
        });
        starred = star(7);
        await show(<NotesScreen />, long);
        await fireEvent.press(button(/, Favorites$/));
        expect(measure).not.toHaveBeenCalled();
        await fireEvent.press(button(/, Favorites$/));
        expect(measure).toHaveBeenCalled();
        expect(scroll).toHaveBeenCalledTimes(times);
        jest.restoreAllMocks();
    });

    test("five or fewer need no row", async () => {
        starred = star(5);
        await show(<NotesScreen />, { ...long, recent: opened.slice(0, 5) });
        expect(drawn()).toBe(10);
        expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
    });
});

describe("Task Notes and Chat Notes", () => {
    const task = (id: string, name: string, milestone?: number) =>
        note(id, name, {
            kind: "task",
            section: "task",
            place: `KSK-${id} A task`,
            project: 1,
            ...(milestone !== undefined && { milestone }),
        });
    const many = [11, 12, 13, 14, 15, 16];
    const filed: NoteLists = {
        notes: [
            ...many.map((id) => task(String(id), `In ${id}`, id)),
            task("20", "In the old one", 20),
            task("21", "Loose"),
            note("30", "Results", {
                kind: "chat",
                section: "chat",
                place: "Front desk",
                link: { chatId: "c1", chatType: "gm" },
            }),
        ],
        folders: [],
        recent: [],
        projects: [{ id: 1, name: "Kiosk" }],
        milestones: [
            ...many.map((id) => ({ id, title: `Milestone ${id}`, closed: false })),
            { id: 20, title: "Old one", closed: true },
        ],
    };
    beforeEach(() => choices.set({ showAll: [] }));

    test("Task Notes opens with its projects, and a project with its milestones", async () => {
        mockParams = { section: "task" };
        await show(<SectionScreen />, filed);
        await fireEvent.press(button("Kiosk, 7 notes"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/task?project=1");

        await screen.unmount();
        mockParams = { section: "task", project: "1" };
        await show(<SectionScreen />, filed);
        // Six: a row that would show one more is that one instead.
        expect(button(/^Loose\. KSK-21 A task/)).toBeOnTheScreen();
        await fireEvent.press(button("Milestone 16, 1 note"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/task?project=1&milestone=16");
        expect(screen.queryByRole("button", { name: /^Old one/ })).toBeNull();
        await fireEvent.press(screen.getByRole("switch", { name: "Closed milestones, 1" }));
        await fireEvent.press(button("Show all (7), Milestones"));
        expect(button("Old one, Closed, 1 note")).toBeOnTheScreen();
    });

    test("a milestone shows its notes", async () => {
        mockParams = { section: "task", project: "1", milestone: "20" };
        await show(<SectionScreen />, filed);
        expect(rows()).toEqual([expect.stringMatching(/^In the old one\. KSK-20 A task/)]);
    });

    test("Chat Notes opens with its chats", async () => {
        mockParams = { section: "chat" };
        await show(<SectionScreen />, filed);
        await fireEvent.press(button("Front desk, 1 note"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/chat?chat=c1");
    });
});
