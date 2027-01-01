/**
 * What a person does with one note besides writing in it: move, delete, take it out as
 * Markdown, and bring a file in as a new note. The server decides what is allowed; what is offered
 * here follows its rules, so that a choice is rarely refused.
 */
import { type Api, ApiError } from "./api";
import type { NoteKind } from "./links";
import { rightsOf } from "./note-folders";
import { keyOf, type NoteLists } from "./notes";

declare const TextDecoder: new (
    encoding: string,
    options: { fatal: boolean }
) => { decode(bytes: Uint8Array): string };

const NOTE_OWNER = 1;
const NOTE_EDITOR = 2;
/** The longest title the server keeps. */
export const LONGEST_TITLE = 255;
/** What the server converts at most, and the largest page (HTML) note of any plan. */
export const MOST_MARKDOWN_BYTES = 256 * 1024;
export const MOST_HTML_BYTES = 1024 * 1024;

export interface NoteFacts {
    title: string;
    /** 1 owner, 2 editor, 3 viewer. */
    role: number;
    /** This person wrote it, and it is a personal note. */
    own: boolean;
    folder: number | null;
    /** A page (HTML) note: it is shown, and not written out. */
    html: boolean;
}

export interface NoteRights {
    move: boolean;
    remove: boolean;
    export: boolean;
    /** A file can become a note beside this one. */
    importBeside: boolean;
}

export function rightsOfNote(
    kind: NoteKind,
    facts: NoteFacts,
    lists: NoteLists | null
): NoteRights {
    const writes = facts.role <= NOTE_EDITOR;
    const folder = lists?.folders.find((one) => one.id === facts.folder);
    const beside = facts.folder === null ? facts.own : !!folder && rightsOf(folder).add;
    return {
        move: kind === "personal" && facts.own,
        remove: writes,
        export: !facts.html,
        importBeside: kind === "personal" && beside,
    };
}

/** What the device's lists already say of a note of one's own, before the server answers. */
export function factsFromLists(
    lists: NoteLists | null,
    kind: NoteKind,
    id: string
): NoteFacts | null {
    const row = lists?.notes.find((one) => keyOf(one) === keyOf({ kind, id }));
    if (!row || row.section !== "mine") return null;
    return { title: row.title, role: NOTE_OWNER, own: true, folder: row.folder, html: false };
}

export interface MovePlace {
    /** Null: the top of My Notes. */
    id: number | null;
    section: "mine" | "team";
    name: string;
    depth: number;
    /** Where the note is now. */
    here: boolean;
}

/** My Notes and its folders, then the team folders this person may add to. */
export function placesForNote(
    lists: NoteLists,
    folder: number | null,
    /** A sub-note stands under a note: moving it to a place takes it out, also to the top. */
    sub = false
): MovePlace[] {
    const under = (
        section: "mine" | "team",
        parent: number | null,
        depth: number
    ): MovePlace[] => {
        const some = lists.folders.filter((one) => one.section === section);
        const known = new Set(some.map(({ id }) => id));
        return some
            .filter((one) => (known.has(one.parent ?? -1) ? one.parent : null) === parent)
            .sort((a, b) => a.name.localeCompare(b.name))
            .flatMap((one) => {
                const below = under(section, one.id, depth + 1);
                const here = !sub && one.id === folder;
                const allowed = here || (rightsOf(one).add && !one.external);
                // Shown also when it cannot be chosen itself, so that what is in it has its place.
                if (!allowed && !below.length) return [];
                return [{ id: one.id, section, name: one.name, depth, here }, ...below];
            });
    };
    return [
        { id: null, section: "mine", name: "", depth: 0, here: !sub && folder === null },
        ...under("mine", null, 1),
        ...under("team", null, 0),
    ];
}

export type NoteProblem =
    | "offline"
    | "forbidden"
    | "held"
    | "tooLarge"
    | "notText"
    | "notYet"
    | "limit"
    | "noPlan"
    | "subNotes"
    | "failed";

export class NoteRefused extends Error {
    override name = "NoteRefused";
    constructor(readonly problem: NoteProblem) {
        super(`note: ${problem}`);
    }
}

export function noteProblem(error: unknown): NoteProblem {
    if (error instanceof NoteRefused) return error.problem;
    if (!(error instanceof ApiError)) return "failed";
    if (error.limitReached) return "limit";
    if (error.kind === "offline") return "offline";
    if (error.status === 413) return "tooLarge";
    // One the lists here do not show: the server saw it.
    if (error.code === "has_children") return "subNotes";
    if (error.status === 409) return "held";
    return error.kind === "forbidden" ? "forbidden" : "failed";
}

export const isPage = (name: string) => /\.html?$/i.test(name);
/** A larger file is not read at all. */
export const mostBytes = (name: string) => (isPage(name) ? MOST_HTML_BYTES : MOST_MARKDOWN_BYTES);

/** Deleting a note leaves the ones under it without a place, as the web app says: not then. */
export const hasSubNotes = ({ notes }: NoteLists, kind: NoteKind, id: string): boolean =>
    notes.some((one) => one.kind === kind && one.parent === id);

/** The note is named after the file, without the ending that says what kind it is. */
export const titleFromName = (name: string): string =>
    name
        .replace(/\.(md|markdown|txt|html?)$/i, "")
        .trim()
        .slice(0, LONGEST_TITLE);

/** A name the file system takes, for a note that is written out. */
export const fileNameOf = (title: string): string =>
    `${
        title
            .replace(/[\\/:*?"<>|\u0000-\u001f\s]+/g, " ")
            .trim()
            .slice(0, 80) || "note"
    }.md`;

/** The text of a file. Refused when it is too large or is not text (a picture, a PDF). */
export function textOf(name: string, bytes: Uint8Array): string {
    if (bytes.length > mostBytes(name)) {
        throw new NoteRefused("tooLarge");
    }
    let text: string;
    try {
        const wide =
            bytes[0] === 0xff && bytes[1] === 0xfe
                ? "utf-16le"
                : bytes[0] === 0xfe && bytes[1] === 0xff
                  ? "utf-16be"
                  : "utf-8";
        text = new TextDecoder(wide, { fatal: true }).decode(bytes);
    } catch {
        throw new NoteRefused("notText");
    }
    if (text.includes("\u0000")) throw new NoteRefused("notText");
    return text.replace(/^\ufeff/, "");
}

const PATHS: Record<NoteKind, string> = { personal: "personal", task: "task", chat: "chat" };
const CONVERT = "/api/v3/notes/markdown/";

export function createNoteActions({
    api,
    teamId,
    userId,
    changed,
    newId,
}: {
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    userId: string;
    /** The lists are not what they were: they are asked for again. */
    changed: () => Promise<unknown>;
    /** A new UUID. */
    newId: () => string;
}) {
    const who = { team_id: teamId, user_id: userId };
    const server = (): Api => {
        if (!api) throw new ApiError("offline");
        return api;
    };
    async function change<T>(work: (api: Api) => Promise<T>): Promise<T> {
        const to = server();
        try {
            return await work(to);
        } finally {
            // Also after a lost answer.
            void changed().catch(() => {});
        }
    }
    const single = (kind: NoteKind, id: string) =>
        server().get<Record<string, unknown> | null>(`/api/v2/note/${PATHS[kind]}/single/`, {
            ...who,
            note_id: id,
        });
    /** The conversion route of a server that does not have it yet answers that it is not there. */
    const convert = <T>(body: unknown) =>
        server()
            .post<T>(CONVERT, body)
            .catch((error: unknown) => {
                if (error instanceof ApiError && error.kind === "not-found") {
                    throw new NoteRefused("notYet");
                }
                throw error;
            });

    return {
        async facts(kind: NoteKind, id: string): Promise<NoteFacts> {
            const note = await single(kind, id);
            if (!note || typeof note.roleId !== "number") throw new ApiError("rejected");
            return {
                title: typeof note.title === "string" ? note.title.trim() : "",
                role: note.roleId,
                own: kind === "personal" && String(note.ownerId) === userId,
                folder: typeof note.folderId === "number" ? note.folderId : null,
                html: note.bodyFormat === "html",
            };
        },

        remove(kind: NoteKind, id: string) {
            return change((to) =>
                to
                    .delete(`/api/v2/note/${PATHS[kind]}/`, { ...who, note_id: id })
                    .catch((error: unknown) => {
                        // Gone already, also when an earlier answer was lost.
                        if (!(error instanceof ApiError) || error.kind !== "not-found")
                            throw error;
                    })
            );
        },

        /** Of a personal note. */
        move(id: string, folder: number | null) {
            return change((to) =>
                to.put("/api/v2/note/personal/move/", {
                    ...who,
                    note_id: Number(id),
                    folder_id: folder,
                })
            );
        },

        /** The note as the server has it now, as Markdown. */
        async markdown(kind: NoteKind, id: string): Promise<{ title: string; markdown: string }> {
            const note = await single(kind, id);
            if (!note || !Array.isArray(note.body)) throw new ApiError("rejected");
            const { markdown } = await convert<{ markdown: string }>({ blocks: note.body });
            return { title: typeof note.title === "string" ? note.title.trim() : "", markdown };
        },

        /**
         * A file as a new note in a folder or at the top of My Notes, named after it. Its id.
         * `team`: the folder is one of the team's, which a page (HTML) note has to be told.
         */
        importFile(
            file: { name: string; bytes: Uint8Array },
            untitled: string,
            folder: number | null,
            team: boolean
        ): Promise<string> {
            const text = textOf(file.name, file.bytes);
            const title = titleFromName(file.name) || untitled;
            return change(async (to) => {
                if (isPage(file.name)) {
                    const made = await to
                        .post<{ saved?: boolean; note_id?: number }>(
                            "/api/v3/notes/html/import/",
                            {
                                team_id: teamId,
                                html: text,
                                title,
                                note_type: team ? "team" : "personal",
                                ...(folder !== null && { folder_id: folder }),
                            }
                        )
                        .catch((error: unknown) => {
                            if (error instanceof ApiError && error.kind === "not-found") {
                                throw new NoteRefused("notYet");
                            }
                            throw error;
                        });
                    if (typeof made?.note_id !== "number") throw new NoteRefused("noPlan");
                    return String(made.note_id);
                }
                const { blocks } = await convert<{ blocks: unknown[] }>({ markdown: text });
                const made = await to.post<{ noteId?: unknown }>("/api/v2/note/personal/", {
                    ...who,
                    correlation_id: newId(),
                    title,
                    folder_id: folder,
                    // What the web app begins a note with, for a file with nothing in it.
                    body: blocks.length
                        ? blocks
                        : [{ type: "paragraph", content: [], children: [] }],
                });
                if (typeof made?.noteId !== "number") throw new ApiError("rejected");
                return String(made.noteId);
            });
        },
    };
}

export type NoteActions = ReturnType<typeof createNoteActions>;
