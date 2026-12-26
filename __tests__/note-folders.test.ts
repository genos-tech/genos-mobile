import type { Api } from "@shared/api";
import { ApiError } from "@shared/api";
import {
    contentsOf,
    createNoteFolders,
    destinationsOf,
    problemOf,
    rightsOf,
} from "@shared/note-folders";
import { type Folder, loadNotes, type NoteLists, type NoteRow } from "@shared/notes";

const folder = (id: number, parent: number | null = null, over: Partial<Folder> = {}): Folder => ({
    id,
    section: "mine",
    name: `Folder ${id}`,
    parent,
    ...over,
});
const note = (id: string, inside: number | null): NoteRow => ({
    id,
    kind: "personal",
    section: "mine",
    title: id,
    folder: inside,
    parent: null,
    place: "",
    at: 0,
});
const lists: NoteLists = {
    notes: [note("a", 1), note("b", 2), note("c", 3), note("d", null)],
    folders: [folder(1), folder(2, 1), folder(3, 2), folder(4)],
    recent: [],
};

test("deleting a folder takes what stands in it, however deep", () => {
    expect(contentsOf(lists, lists.folders[0]!)).toEqual({ folders: 2, notes: 3 });
    expect(contentsOf(lists, lists.folders[3]!)).toEqual({ folders: 0, notes: 0 });
});

test("a folder never goes into itself, and the one it is in is marked", () => {
    expect(destinationsOf(lists, lists.folders[1]!)).toEqual([
        { id: null, name: "", depth: 0, here: false },
        { id: 1, name: "Folder 1", depth: 1, here: true },
        { id: 4, name: "Folder 4", depth: 1, here: false },
    ]);
});

test("a team folder goes only where the person may write", () => {
    const team = (id: number, parent: number | null, over: Partial<Folder>) =>
        folder(id, parent, { section: "team", ...over });
    const some = [
        team(1, null, { role: 3 }),
        team(2, 1, { role: 2 }),
        team(3, null, { role: 3 }),
        team(4, null, { role: 1, inherits: true }),
    ];
    // It takes its access from the folder above, so the top is not offered.
    expect(destinationsOf({ ...lists, folders: some }, some[3]!)).toEqual([
        { id: 1, name: "Folder 1", depth: 0, here: false },
        { id: 2, name: "Folder 2", depth: 1, here: false },
    ]);
});

test.each([
    [{}, [true, true, true, true]],
    [{ section: "team" as const, role: 1 }, [true, true, true, true]],
    [{ section: "team" as const, role: 2 }, [true, true, true, false]],
    [{ section: "team" as const, role: 3 }, [false, false, false, false]],
    [{ section: "team" as const }, [false, false, false, false]],
    [{ section: "team" as const, role: 1, external: true }, [true, false, false, false]],
])("what %j may do with a folder", (over, expected) => {
    const { add, rename, move, remove } = rightsOf(folder(1, null, over));
    expect([add, rename, move, remove]).toEqual(expected);
});

test("the server's folder rows say what the person is in them", async () => {
    const api = {
        get: async (path: string) =>
            path.endsWith("/note/team/folder/")
                ? [
                      { folderId: 1, name: "A", myRoleId: 2, visibility: null },
                      { folderId: 2, name: "B", myRoleId: 1, visibility: "public" },
                      { folderId: 3, name: "C", myRoleId: 2, isExternal: true },
                  ]
                : path.endsWith("/recent/meta/")
                  ? {}
                  : [],
    } as unknown as Api;
    expect((await loadNotes(api, "t", "u")).folders).toEqual([
        { id: 1, section: "team", name: "A", parent: null, role: 2, inherits: true },
        { id: 2, section: "team", name: "B", parent: null, role: 1 },
        { id: 3, section: "team", name: "C", parent: null, role: 2, external: true },
    ]);
});

test("each change is sent to its route, and the lists are asked for again", async () => {
    const calls: unknown[] = [];
    const changed = jest.fn(async () => {});
    const api = {
        post: async (path: string, body: unknown) => {
            calls.push(["post", path, body]);
            return { noteId: 41 };
        },
        put: async (path: string, body: unknown) => void calls.push(["put", path, body]),
        delete: async (path: string, query: unknown) => void calls.push(["delete", path, query]),
    } as unknown as Api;
    const does = createNoteFolders({ api, teamId: "t", userId: "u", changed });
    const who = { team_id: "t", user_id: "u" };
    await does.create("mine", "A", null);
    await does.create("team", "B", null, "public");
    await does.rename(folder(2), "C");
    await does.move(folder(2, null, { section: "team" }), 3);
    await does.remove(folder(2));
    expect(await does.newNote("Untitled", 2)).toBe("41");
    await does.star({ kind: "note", id: "7", noteKind: "chat" }, true);
    await does.star({ kind: "folder", id: "2" }, false);
    expect(calls).toEqual([
        ["post", "/api/v2/note/personal/folder/", { ...who, name: "A", parent_folder_id: null }],
        [
            "post",
            "/api/v2/note/team/folder/",
            { ...who, name: "B", parent_folder_id: null, visibility: "public" },
        ],
        ["put", "/api/v2/note/personal/folder/", { ...who, folder_id: 2, name: "C" }],
        ["put", "/api/v2/note/team/folder/", { ...who, folder_id: 2, parent_folder_id: 3 }],
        ["delete", "/api/v2/note/personal/folder/", { ...who, folder_id: "2" }],
        [
            "post",
            "/api/v2/note/personal/",
            {
                ...who,
                title: "Untitled",
                folder_id: 2,
                body: [{ type: "paragraph", content: [], children: [] }],
            },
        ],
        ["post", "/api/v2/note/favorite/", { ...who, note_id: "7", note_type: "3" }],
        ["delete", "/api/v2/note/favorite/folder/", { ...who, folder_id: "2" }],
    ]);
    expect(changed).toHaveBeenCalledTimes(6);
});

test("with no server it says offline; a folder with others' things says so", async () => {
    const does = createNoteFolders({ api: null, teamId: "t", userId: "u", changed: jest.fn() });
    await expect(does.rename(folder(1), "x")).rejects.toMatchObject({ kind: "offline" });
    expect(problemOf(new ApiError("offline"))).toBe("offline");
    expect(problemOf(new ApiError("rejected", 409))).toBe("held");
    expect(problemOf(new ApiError("server", 500))).toBe("failed");
    expect(problemOf(new Error("x"))).toBe("failed");
});

test("what goes with a folder counts the notes that belong to its notes, too", () => {
    const own = { ...note("e", null), parent: "a" };
    const all = { ...lists, notes: [...lists.notes, own] };
    expect(contentsOf(all, all.folders[0]!)).toEqual({ folders: 2, notes: 4 });
});
