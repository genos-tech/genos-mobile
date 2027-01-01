import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import {
    createNotes,
    findNotes,
    loadNotes,
    milestoneNotes,
    noteChats,
    notesOfChat,
    projectNotes,
    taskProjects,
    type NoteLists,
    type NoteRow,
    shelfOf,
} from "@shared/notes";

import { nodeDatabase } from "./helpers/node-database";

const DAY = "2026-12-24T";
const row = (noteId: number, over: object = {}) => ({
    noteType: 1,
    noteId,
    parentNoteId: null,
    folderId: null,
    title: `Note ${noteId}`,
    tsUpdated: `${DAY}09:00:00.123456Z`,
    ...over,
});

/** What genos-api answers, by list. */
const answers = (): Record<string, unknown> => ({
    "personal/meta": [row(1, { folderId: 3 }), row(7, { title: "  " }), row(9, { folderId: 5 })],
    "personal/folder": [{ folderId: 3, parentFolderId: null, name: "Visits" }],
    "personal/shared/meta": [row(4, { ownerName: "Clara Jensen" })],
    "team/meta": [row(9, { folderId: 5, ownerName: "Me" })],
    "team/folder": [{ folderId: 5, parentFolderId: null, name: "Launch" }],
    "task/meta": [row(1, { noteType: 2, displayId: "KSK-214", taskTitle: "Opening hours" })],
    "chat/meta": [row(1, { noteType: 3, chatName: "Front desk" })],
    "recent/meta": {
        personalNotes: [row(1, { tsOpenedAt: `${DAY}10:00:00Z` })],
        taskNotes: [row(8, { noteType: 2, taskTitle: "Old", tsOpenedAt: `${DAY}11:00:00Z` })],
        chatNotes: [],
    },
});

const serve = (lists: Record<string, unknown>) => {
    const get = jest.fn(async (path: string) => {
        const answer = lists[/note\/(.+)\/$/.exec(path)![1]!];
        if (answer instanceof Error) throw answer;
        return answer;
    });
    return { api: { get } as unknown as Api, get };
};
const load = (lists: Record<string, unknown>) => loadNotes(serve(lists).api, "team", "me");

describe("what the server answers", () => {
    test("each note once, with the place it belongs to", async () => {
        const { api, get } = serve(answers());
        const { notes } = await loadNotes(api, "team", "me");
        expect(notes.map(({ kind, id, section, place }) => [kind, id, section, place])).toEqual([
            ["personal", "9", "team", "Launch"],
            ["personal", "1", "mine", "Visits"],
            ["personal", "7", "mine", ""],
            ["task", "1", "task", "KSK-214 Opening hours"],
            ["personal", "4", "shared", "Clara Jensen"],
            ["chat", "1", "chat", "Front desk"],
        ]);
        expect(notes[2]!.title).toBe("");
        expect(get).toHaveBeenCalledWith("/api/v2/note/team/meta/", {
            team_id: "team",
            user_id: "me",
        });
    });

    test("the last opened first, also one that is in no list", async () => {
        const { recent } = await load(answers());
        expect(recent.map(({ title, place, at }) => [title, place, at])).toEqual([
            ["Note 8", "Old", Date.parse(`${DAY}11:00:00Z`)],
            ["Note 1", "Visits", Date.parse(`${DAY}10:00:00Z`)],
        ]);
    });

    test("a list that is not for this person is empty; any other failure is one", async () => {
        const refused = { ...answers(), "team/meta": new ApiError("forbidden") };
        expect((await load(refused)).notes.find(({ id }) => id === "9")!.section).toBe("mine");
        await expect(
            load({ ...answers(), "team/meta": new ApiError("offline") })
        ).rejects.toThrow();
        await expect(load({ ...answers(), "team/meta": { detail: "?" } })).rejects.toThrow();
    });
});

const note = (id: string, at: number, over: Partial<NoteRow> = {}): NoteRow => ({
    id,
    kind: "personal",
    section: "mine",
    title: `Note ${id}`,
    folder: null,
    parent: null,
    place: "",
    at,
    ...over,
});
const lists: NoteLists = {
    notes: [
        note("1", 1),
        note("2", 5, { folder: 1 }),
        note("3", 9, { folder: 1, parent: "2" }),
        note("4", 7, { folder: 2 }),
        note("5", 6, { parent: "99" }),
        note("6", 8, { folder: 99 }),
        note("7", 3, { section: "team", folder: 3 }),
    ],
    folders: [
        { id: 1, section: "mine", name: "Visits", parent: null },
        { id: 2, section: "mine", name: "Berlin", parent: 1 },
        { id: 3, section: "team", name: "Launch", parent: 98 },
        { id: 4, section: "mine", name: "Archive", parent: null },
    ],
    recent: [],
};

describe("a shelf", () => {
    test("folders by name with all that is in them, then the notes that stand alone", () => {
        const { folders, notes } = shelfOf(lists, "mine", null);
        expect(folders.map(({ name, count }) => [name, count])).toEqual([
            ["Archive", 0],
            ["Visits", 3],
        ]);
        // The parent of one and the folder of another are not visible to this person.
        expect(notes.map(({ id }) => id)).toEqual(["6", "5", "1"]);
    });

    test("in a folder, a note below the one it belongs to", () => {
        const { folders, notes } = shelfOf(lists, "mine", 1);
        expect(folders.map(({ name, count }) => [name, count])).toEqual([["Berlin", 1]]);
        expect(notes.map(({ id, depth }) => [id, depth])).toEqual([
            ["2", 0],
            ["3", 1],
        ]);
    });

    test("a folder whose own folder is hidden stands at the top", () => {
        expect(shelfOf(lists, "team", null).folders.map(({ name }) => name)).toEqual(["Launch"]);
    });
});

test("the search takes every word, from the title and the place", () => {
    const some = {
        ...lists,
        notes: [
            note("1", 1, { title: "Demo script", place: "Visits" }),
            note("2", 2, { title: "印刷テストの結果" }),
            note("3", 3, { title: "Demo of the kiosk" }),
        ],
    };
    const found = (query: string) => findNotes(some, query).map(({ id }) => id);
    expect(found("DEMO")).toEqual(["3", "1"]);
    expect(found("visits demo")).toEqual(["1"]);
    expect(found("テスト")).toEqual(["2"]);
    expect(found("nothing")).toEqual([]);
});

describe("on the device", () => {
    const stops: (() => void)[] = [];
    afterEach(() => stops.splice(0).forEach((stop) => stop()));

    async function made(load: (() => Promise<NoteLists>) | null, store?: never) {
        const database = nodeDatabase();
        await migrate(database);
        const kept = store ?? createStore(database);
        const onError = jest.fn();
        const notes = createNotes({ store: kept, load, now: () => 1000, onError });
        stops.push(notes.stop);
        return { notes, store: kept, onError };
    }

    test("the lists are kept, and shown at once the next time, also without a network", async () => {
        const first = await made(async () => lists);
        await first.notes.refresh();
        expect(first.notes.get()).toEqual({ status: "ready", value: lists, asOf: 1000 });

        const offline = async () => Promise.reject(new ApiError("offline"));
        const next = createNotes({ store: first.store, load: offline, now: () => 2000 });
        stops.push(next.stop);
        await next.refresh();
        expect(next.get()).toEqual({ status: "ready", value: lists, asOf: 1000 });
    });

    test("nothing on the device and no answer: failed, and another try can work", async () => {
        const load = jest.fn(async () => lists);
        load.mockRejectedValueOnce(new ApiError("offline"));
        const { notes, onError } = await made(load);
        await notes.refresh();
        expect(notes.get().status).toBe("failed");
        expect(onError).toHaveBeenCalled();
        const again = notes.retry();
        expect(notes.get().status).toBe("loading");
        await again;
        expect(notes.get().status).toBe("ready");
    });

    test("asked for with a new connection only while a screen shows them", async () => {
        const load = jest.fn(async () => lists);
        const { notes } = await made(load);
        await notes.onConnected();
        expect(load).not.toHaveBeenCalled();
        const leave = notes.watch();
        await notes.refresh();
        expect(load).toHaveBeenCalledTimes(1);
        notes.onOffline();
        expect(notes.isOffline()).toBe(true);
        await notes.onConnected();
        expect(notes.isOffline()).toBe(false);
        expect(load).toHaveBeenCalledTimes(2);
        leave();
        leave();
        await notes.onConnected();
        expect(load).toHaveBeenCalledTimes(2);
    });

    test("the same answer draws nothing again, and an answer after the sign-out is dropped", async () => {
        let answer = (_: NoteLists) => {};
        const load = jest
            .fn<Promise<NoteLists>, []>()
            .mockResolvedValueOnce(lists)
            .mockResolvedValueOnce(JSON.parse(JSON.stringify(lists)) as NoteLists)
            .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        const { notes } = await made(load);
        await notes.refresh();
        await notes.refresh();
        expect(notes.get().value).toBe(lists);
        const last = notes.refresh();
        await Promise.resolve();
        notes.stop();
        await new Promise((resolve) => setTimeout(resolve, 20));
        answer({ notes: [], folders: [], recent: [] });
        await last;
        expect(notes.get().value).toBe(lists);
    });
});

describe("before the tab is opened", () => {
    const TEN_MINUTES = 10 * 60_000;

    async function setup() {
        const db = nodeDatabase();
        await migrate(db);
        const store = createStore(db);
        const clock = { now: 1 };
        const fail = { on: false };
        const load = jest.fn(async (atOnce?: number) => {
            if (fail.on) throw new ApiError("offline");
            return loadNotes(serve(answers()).api, "team", "me", atOnce);
        });
        const notes = createNotes({ store, load, now: () => clock.now });
        return { notes, load, clock, fail };
    }

    test("the lists are asked for only when the copy is old, a few requests at once", async () => {
        const { notes, load, clock } = await setup();
        expect((await notes.fresh(TEN_MINUTES))!.notes).not.toHaveLength(0);
        expect(load.mock.calls).toEqual([[2]]);

        clock.now += TEN_MINUTES - 1;
        expect(await notes.fresh(TEN_MINUTES)).not.toBeNull();
        expect(load).toHaveBeenCalledTimes(1);

        clock.now += 1;
        await notes.fresh(TEN_MINUTES);
        expect(load).toHaveBeenCalledTimes(2);
    });

    test("an old copy does not count as what the server says now", async () => {
        const { notes, clock, fail } = await setup();
        await notes.fresh(TEN_MINUTES);
        clock.now += TEN_MINUTES;
        fail.on = true;
        expect(await notes.fresh(TEN_MINUTES)).toBeNull();
        // It stays on the screen all the same.
        expect(notes.get().value).not.toBeNull();
    });

    test("a failure that nobody waits for leaves no error for the tab to open with", async () => {
        const { notes, fail } = await setup();
        fail.on = true;
        expect(await notes.fresh(TEN_MINUTES)).toBeNull();
        expect(notes.get().status).toBe("loading");
    });

    test("no more requests are on their way than asked for", async () => {
        const { api } = serve(answers());
        let now = 0;
        let most = 0;
        const slow = {
            get: async (path: string, query: Record<string, string>) => {
                most = Math.max(most, ++now);
                await new Promise((done) => setTimeout(done, 1));
                now -= 1;
                return api.get(path, query);
            },
        } as unknown as Api;
        const lists = await loadNotes(slow, "team", "me", 2);
        expect(most).toBe(2);
        expect(lists).toEqual(await load(answers()));
    });
});

describe("how the notes of tasks are filed", () => {
    const task = (taskId: number, over: object = {}) => ({
        taskId,
        title: `Task ${taskId}`,
        displayId: `KSK-${taskId}`,
        isMilestone: false,
        status: "WIP",
        ...over,
    });
    const milestone = (taskId: number, status: string) =>
        task(taskId, { isMilestone: true, status });
    const taskRow = (noteId: number, over: object) =>
        row(noteId, {
            noteType: 2,
            projectId: 1,
            projectName: "Kiosk",
            taskTitle: "A task",
            isMilestone: false,
            taskStatus: "WIP",
            ancestors: [],
            ...over,
        });
    const taskLists = () =>
        load({
            ...answers(),
            "task/meta": [
                // Below a task below an open milestone.
                taskRow(11, { taskId: 3, ancestors: [milestone(10, "WIP"), task(2)] }),
                // On a closed milestone's own task.
                taskRow(12, { taskId: 20, isMilestone: true, taskStatus: "Closed" }),
                taskRow(13, { taskId: 4 }),
                taskRow(14, { taskId: 4, parentNoteId: 13 }),
                // Another project, whose only note is in a closed milestone.
                taskRow(15, {
                    projectId: 2,
                    projectName: "Shop",
                    taskId: 31,
                    ancestors: [milestone(30, "Rejected")],
                }),
            ],
        });

    test("by project and by the nearest milestone; closed ones only when asked for", async () => {
        const lists = await taskLists();
        expect(taskProjects(lists, false)).toEqual({
            projects: [{ id: 1, name: "Kiosk", count: 3 }],
            notes: [],
            closed: 2,
        });
        expect(taskProjects(lists, true).projects).toEqual([
            { id: 1, name: "Kiosk", count: 4 },
            { id: 2, name: "Shop", count: 1 },
        ]);

        const kiosk = projectNotes(lists, 1, false);
        expect(kiosk.milestones).toEqual([{ id: 10, name: "Task 10", count: 1, closed: false }]);
        expect(kiosk.closed).toBe(1);
        expect(kiosk.notes.map(({ id, depth }) => [id, depth])).toEqual([
            ["13", 0],
            ["14", 1],
        ]);
        expect(projectNotes(lists, 1, true).milestones.map(({ id }) => id)).toEqual([10, 20]);
        expect(milestoneNotes(lists, 1, 10).map(({ id }) => id)).toEqual(["11"]);
    });

    test("by chat", async () => {
        const lists = await load(answers());
        const [chat] = noteChats(lists);
        expect(chat).toMatchObject({ name: "Front desk", count: 1 });
        expect(notesOfChat(lists, chat!.id)).toHaveLength(1);
    });
});
