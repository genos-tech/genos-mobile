import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { type DataState, retryData, useDataState } from "@/features/data/data";
import { NotesScreen } from "@/features/notes/notes-screen";
import { SectionScreen } from "@/features/notes/section-screen";
import type { NoteLists, NoteRow } from "@shared/notes";

import { title } from "./helpers/task-bars";

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        router: { push: (path: string) => mockPush(path), navigate: mockPush },
        useRouter: () => ({ push: mockPush }),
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

beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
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
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { notes },
    } as unknown as DataState);
    await render(<>{what}</>);
    return notes;
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const rows = () =>
    screen.getAllByRole("button").map((one) => String(one.props.accessibilityLabel));

describe("the tab", () => {
    test("where the notes are, then the ones opened last", async () => {
        const notes = await show(<NotesScreen />, lists);
        expect(notes.watch).toHaveBeenCalled();
        expect(rows().filter((name) => !/Account|capture|Genos/.test(name))).toEqual([
            "My Notes, 4 notes",
            "Team Notes, 0 notes",
            "Task notes, 1 note",
            expect.stringMatching(/^Decision\. KSK-214 Hours\. \d+:10/),
            expect.stringMatching(/^Lindholm visit\. Visits\. /),
            // It is in no folder, so its section says where it is.
            expect.stringMatching(/^Demo script\. My Notes\. /),
        ]);
        await fireEvent.press(button("Task notes, 1 note"));
        expect(mockPush).toHaveBeenLastCalledWith("/notes/task");
        await fireEvent.press(button(/^Decision/));
        expect(mockPush).toHaveBeenLastCalledWith("/note/5?kind=task");
    });

    test("the search looks in all of them, and says when there is none", async () => {
        await show(<NotesScreen />, lists);
        const type = (text: string) =>
            fireEvent.changeText(screen.getByLabelText("Search notes by title"), text);
        await type("ques");
        expect(button(/^Questions\. Visits/)).toBeOnTheScreen();
        expect(screen.queryByText("My Notes")).toBeNull();
        await type("xyz");
        expect(screen.getByText("No notes found")).toBeOnTheScreen();
        await type("");
        expect(button("My Notes, 4 notes")).toBeOnTheScreen();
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
