import { type Api, ApiError } from "@shared/api";
import {
    createNoteActions,
    factsFromLists,
    fileNameOf,
    hasSubNotes,
    MOST_MARKDOWN_BYTES,
    type NoteFacts,
    noteProblem,
    placesForNote,
    rightsOfNote,
    textOf,
    titleFromName,
} from "@shared/note-actions";
import type { Folder, NoteLists } from "@shared/notes";

const folder = (id: number, over: Partial<Folder> = {}): Folder => ({
    id,
    section: "mine",
    name: `Folder ${id}`,
    parent: null,
    ...over,
});
const lists: NoteLists = {
    notes: [
        {
            id: "7",
            kind: "personal",
            section: "mine",
            title: "Plan",
            folder: 1,
            parent: null,
            place: "",
            at: 0,
        },
    ],
    folders: [
        folder(1),
        folder(2, { parent: 1 }),
        folder(5, { section: "team", role: 2 }),
        folder(6, { section: "team", role: 3 }),
    ],
    recent: [],
};
const facts = (over: Partial<NoteFacts> = {}): NoteFacts => ({
    title: "Plan",
    role: 1,
    own: true,
    folder: null,
    html: false,
    ...over,
});

const bytes = (text: string) => new TextEncoder().encode(text);

test("what a person may do with a note follows the role on it", () => {
    expect(rightsOfNote("personal", facts(), lists)).toEqual({
        move: true,
        remove: true,
        export: true,
        importBeside: true,
    });
    expect(rightsOfNote("personal", facts({ role: 3, own: false, folder: 6 }), lists)).toEqual({
        move: false,
        remove: false,
        export: true,
        importBeside: false,
    });
    // An editor of someone else's note does not move it into their own folders.
    expect(
        rightsOfNote("personal", facts({ role: 2, own: false, folder: 5 }), lists)
    ).toMatchObject({ move: false, remove: true, importBeside: true });
    expect(rightsOfNote("task", facts({ role: 2, own: false }), lists)).toMatchObject({
        move: false,
        importBeside: false,
    });
    expect(rightsOfNote("personal", facts({ html: true }), lists)).toMatchObject({
        export: false,
        remove: true,
    });
});

test("a note of one's own has its actions before the server answers", () => {
    expect(factsFromLists(lists, "personal", "7")).toEqual(facts({ folder: 1 }));
    expect(factsFromLists(lists, "task", "7")).toBeNull();
    expect(factsFromLists(null, "personal", "7")).toBeNull();
});

test("a note goes to My Notes, its folders, or a team folder the person may add to", () => {
    expect(
        placesForNote(lists, 1).map((one) => [one.section, one.id, one.depth, one.here])
    ).toEqual([
        ["mine", null, 0, false],
        ["mine", 1, 1, true],
        ["mine", 2, 2, false],
        ["team", 5, 0, false],
    ]);
});

test("a note with notes under it is not deleted from the phone", () => {
    const under = { ...lists.notes[0]!, id: "8", parent: "7" };
    const with8 = { ...lists, notes: [...lists.notes, under] };
    expect(hasSubNotes(with8, "personal", "7")).toBe(true);
    expect(hasSubNotes(with8, "task", "7")).toBe(false);
    expect(hasSubNotes(lists, "personal", "7")).toBe(false);
    // Also the top of My Notes is a move for a sub-note.
    expect(placesForNote(with8, null, true).some((one) => one.here)).toBe(false);
});

test("the server's refusal over sub-notes is said as that", () => {
    const refused = new ApiError("rejected", 409, false, false, false, "has_children");
    expect(noteProblem(refused)).toBe("subNotes");
    expect(noteProblem(new ApiError("rejected", 409))).toBe("held");
});

test("the note is named after the file, and the file after the note", () => {
    expect(titleFromName(" Release notes.MD ")).toBe("Release notes.MD");
    expect(titleFromName("Release notes.md")).toBe("Release notes");
    expect(titleFromName("page.v2.html")).toBe("page.v2");
    expect(fileNameOf('a/b: "c"?')).toBe("a b c.md");
    expect(fileNameOf("///")).toBe("note.md");
});

test("a file that is too large or not text is refused", () => {
    expect(textOf("a.md", bytes("\ufeff# 見出し"))).toBe("# 見出し");
    expect(textOf("a.md", new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe("A");
    const refused = (name: string, content: Uint8Array) => {
        try {
            textOf(name, content);
        } catch (error) {
            return noteProblem(error);
        }
    };
    expect(refused("a.md", new Uint8Array(MOST_MARKDOWN_BYTES + 1).fill(65))).toBe("tooLarge");
    expect(refused("a.html", new Uint8Array(MOST_MARKDOWN_BYTES + 1).fill(65))).toBeUndefined();
    expect(refused("photo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("notText");
    expect(refused("a.bin", new Uint8Array([65, 0, 66]))).toBe("notText");
});

function fake(answers: (method: string, path: string, body?: unknown) => unknown) {
    const sent: [string, string, unknown?][] = [];
    const go = async (method: string, path: string, body?: unknown) => {
        sent.push([method, path, body]);
        return answers(method, path, body) as never;
    };
    const api: Api = {
        get: (path, query) => go("GET", path, query),
        post: (path, body) => go("POST", path, body),
        put: (path, body) => go("PUT", path, body),
        delete: (path, query) => go("DELETE", path, query),
    };
    const changed = jest.fn(async () => {});
    const actions = createNoteActions({
        api,
        teamId: "t",
        userId: "u",
        changed,
        newId: () => "new",
    });
    return { actions, sent, changed };
}

test("a Markdown file becomes a note in the folder, named after it", async () => {
    const { actions, sent, changed } = fake((_, path) =>
        path === "/api/v3/notes/markdown/" ? { blocks: [{ type: "heading" }] } : { noteId: 12 }
    );
    await expect(
        actions.importFile({ name: "Plan.md", bytes: bytes("# Plan") }, "Untitled", 4, false)
    ).resolves.toBe("12");
    expect(sent).toEqual([
        ["POST", "/api/v3/notes/markdown/", { markdown: "# Plan" }],
        [
            "POST",
            "/api/v2/note/personal/",
            {
                team_id: "t",
                user_id: "u",
                correlation_id: "new",
                title: "Plan",
                folder_id: 4,
                body: [{ type: "heading" }],
            },
        ],
    ]);
    expect(changed).toHaveBeenCalled();
});

test("an HTML file goes to the page import, into a team folder as a team note", async () => {
    const { actions, sent } = fake(() => ({ saved: true, note_id: 3 }));
    await actions.importFile({ name: "a.html", bytes: bytes("<p>a</p>") }, "Untitled", 5, true);
    expect(sent[0]![1]).toBe("/api/v3/notes/html/import/");
    expect(sent[0]![2]).toMatchObject({ note_type: "team", folder_id: 5, title: "a" });
    const free = fake(() => ({ saved: false }));
    await expect(
        free.actions.importFile({ name: "a.html", bytes: bytes("x") }, "Untitled", null, false)
    ).rejects.toMatchObject({ problem: "noPlan" });
});

test("a server without the conversion says that it is not there yet", async () => {
    const { actions } = fake(() => {
        throw new ApiError("not-found", 404);
    });
    await expect(
        actions.importFile({ name: "a.md", bytes: bytes("a") }, "Untitled", null, false)
    ).rejects.toMatchObject({ problem: "notYet" });
});

test("move and delete use the routes of the web app", async () => {
    const { actions, sent } = fake(() => ({}));
    await actions.move("9", null);
    await actions.remove("chat", "9");
    expect(sent).toEqual([
        [
            "PUT",
            "/api/v2/note/personal/move/",
            { team_id: "t", user_id: "u", note_id: 9, folder_id: null },
        ],
        ["DELETE", "/api/v2/note/chat/", { team_id: "t", user_id: "u", note_id: "9" }],
    ]);
});

test("a note that is gone already counts as deleted", async () => {
    const { actions } = fake(() => {
        throw new ApiError("not-found", 404);
    });
    await expect(actions.remove("personal", "9")).resolves.toBeUndefined();
});
