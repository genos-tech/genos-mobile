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
    const does = createNoteFolders({
        api,
        teamId: "t",
        userId: "u",
        changed,
        anew: async () => lists,
        newId: () => "key-1",
    });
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
                correlation_id: "key-1",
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
    const nothing = { anew: async () => null, newId: () => "key" };
    const does = createNoteFolders({
        api: null,
        teamId: "t",
        userId: "u",
        changed: jest.fn(),
        ...nothing,
    });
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

describe("an answer that was lost", () => {
    const lost = () => new ApiError("offline");
    /** A server that does what is asked, and may then not say so. A note's client id counts. */
    function serve() {
        const server = {
            lists: { ...lists } as NoteLists,
            up: true,
            silent: false,
            /** The request does not get there, and nothing is made. */
            cut: false,
            /** What the server or the phone says instead of doing it. */
            no: null as ApiError | null,
            made: 0,
            keys: new Map<string, number>(),
        };
        const changed = jest.fn(async () => {});
        let ids = 0;
        const does = createNoteFolders({
            api: {
                post: async (path: string, body: Record<string, unknown>) => {
                    if (server.no) throw server.no;
                    if (server.cut || !server.up) throw lost();
                    const key = body.correlation_id as string | undefined;
                    let id = key === undefined ? undefined : server.keys.get(key);
                    if (id === undefined) {
                        server.made += 1;
                        id = 40 + server.made;
                        if (key !== undefined) server.keys.set(key, id);
                        if (path.endsWith("/folder/")) {
                            const one = folder(id, null, { name: String(body.name) });
                            server.lists = {
                                ...server.lists,
                                folders: [...server.lists.folders, one],
                            };
                        } else {
                            const one = { ...note(String(id), 2), title: String(body.title) };
                            server.lists = {
                                ...server.lists,
                                notes: [...server.lists.notes, one],
                            };
                        }
                    }
                    if (server.silent) throw lost();
                    return { noteId: id };
                },
                delete: async () => {
                    if (server.silent) throw lost();
                    throw new ApiError("not-found", 404);
                },
            } as unknown as Api,
            teamId: "t",
            userId: "u",
            changed,
            anew: async () => (server.up ? server.lists : null),
            newId: () => `key-${(ids += 1)}`,
        });
        return { server, does, changed };
    }

    test("trying again does not make a second note", async () => {
        const { server, does } = serve();
        server.silent = true;
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "offline" });
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "offline" });
        server.silent = false;
        expect(await does.newNote("Untitled", 2)).toBe("41");
        expect(server.made).toBe(1);
        // That one is answered for: the next is a note of its own.
        expect(await does.newNote("Untitled", 2)).toBe("42");
    });

    test("an older note of the same title is not taken for one that was never made", async () => {
        const { server, does } = serve();
        // Made on the web since the phone last read its lists.
        const older = { ...note("7", 2), title: "Untitled" };
        server.lists = { ...server.lists, notes: [...server.lists.notes, older] };
        server.cut = true;
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "offline" });
        server.cut = false;
        expect(await does.newNote("Untitled", 2)).toBe("41");
    });

    test("a try that never left the phone does not forget the note's id", async () => {
        const { server, does } = serve();
        server.silent = true;
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "offline" });
        server.silent = false;
        server.no = new ApiError("signed-out", undefined, false, true);
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "signed-out" });
        server.no = null;
        expect(await does.newNote("Untitled", 2)).toBe("41");
        expect(server.made).toBe(1);
    });

    test("once the server says that note is gone, the next one is new", async () => {
        const { server, does } = serve();
        server.silent = true;
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ kind: "offline" });
        server.silent = false;
        server.no = new ApiError("rejected", 410);
        await expect(does.newNote("Untitled", 2)).rejects.toMatchObject({ status: 410 });
        server.no = null;
        expect(await does.newNote("Untitled", 2)).toBe("42");
    });

    test("nor an older folder of the same name", async () => {
        const { server, does } = serve();
        const older = folder(7, null, { name: "Trips" });
        server.lists = { ...server.lists, folders: [...server.lists.folders, older] };
        server.cut = true;
        await expect(does.create("mine", "Trips", null)).rejects.toMatchObject({
            kind: "offline",
        });
        server.cut = false;
        await does.create("mine", "Trips", null);
        expect(server.made).toBe(1);
    });

    test("nor a second folder, and the one that arrived is not reported as failed", async () => {
        const { server, does } = serve();
        server.silent = true;
        await does.create("mine", "Trips", null);
        expect(server.made).toBe(1);
    });

    test("a deleted folder does not stay listed", async () => {
        const { server, does, changed } = serve();
        server.silent = true;
        await expect(does.remove(folder(2))).rejects.toMatchObject({ kind: "offline" });
        expect(changed).toHaveBeenCalledTimes(1);
        server.silent = false;
        // Trying again: it is gone already, which is what was wanted.
        await does.remove(folder(2));
    });
});

test("a star and then none: the second waits for the first", async () => {
    const calls: string[] = [];
    let arrive = () => {};
    const api = {
        post: () => new Promise<void>((done) => (arrive = done)).then(() => calls.push("star")),
        delete: async () => void calls.push("unstar"),
    } as unknown as Api;
    const does = createNoteFolders({
        api,
        teamId: "t",
        userId: "u",
        changed: async () => {},
        anew: async () => null,
        newId: () => "key",
    });
    const one = { kind: "folder", id: "2" } as const;
    const both = [does.star(one, true), does.star(one, false)];
    await new Promise((done) => setTimeout(done, 0));
    expect(calls).toEqual([]);
    arrive();
    await Promise.all(both);
    expect(calls).toEqual(["star", "unstar"]);
});
