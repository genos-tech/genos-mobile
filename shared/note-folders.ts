/**
 * Making, renaming, moving and deleting note folders, and a new note in one. The server decides
 * what is allowed. What is offered here follows its rules, so that a choice is rarely refused.
 */
import { type Api, ApiError } from "./api";
import { createTurns } from "./in-turn";
import type { NoteKind } from "./links";
import { type Folder, type NoteLists, shelfOf } from "./notes";
import { isUnclear } from "./tasks";

export type FolderSection = Folder["section"];
/** What can be starred here. */
export type Starred =
    | { kind: "note"; id: string; noteKind: NoteKind }
    | { kind: "folder"; id: string };
export const starredKey = (one: Starred) =>
    one.kind === "note" ? `${one.noteKind}:${one.id}` : `folder:${one.id}`;
const NOTE_TYPES: Record<NoteKind, number> = { personal: 1, task: 2, chat: 3 };
/** "public": everyone in the team. "private": only the people added to it, on the web. */
export type Visibility = "public" | "private";

/** The roles of a team folder, as the server numbers them. */
const OWNER = 1;
const EDITOR = 2;

export interface FolderRights {
    /** A new note or folder in it. */
    add: boolean;
    rename: boolean;
    move: boolean;
    remove: boolean;
}

export function rightsOf(folder: Folder): FolderRights {
    if (folder.section === "mine") return { add: true, rename: true, move: true, remove: true };
    const writes = folder.role !== undefined && folder.role <= EDITOR;
    // One that another team shared is theirs to look after.
    const ours = !folder.external;
    return {
        add: writes,
        rename: writes && ours,
        move: writes && ours,
        remove: folder.role === OWNER && ours,
    };
}

/** The folder, and every folder in it. */
function withInside(folders: Folder[], id: number): Set<number> {
    const found = new Set([id]);
    let size = 0;
    while (found.size !== size) {
        size = found.size;
        for (const one of folders) {
            if (one.parent !== null && found.has(one.parent)) found.add(one.id);
        }
    }
    return found;
}

/**
 * What goes with the folder when it is deleted: what stands in it and in its own folders, with the
 * notes that belong to those notes.
 */
export function contentsOf(lists: NoteLists, folder: Folder) {
    const shelf = shelfOf(lists, folder.section, folder.id);
    return {
        folders: withInside(lists.folders, folder.id).size - 1,
        notes: shelf.folders.reduce((sum, one) => sum + one.count, shelf.notes.length),
    };
}

/** Each folder and note that goes with the folder, to see whether more has come. */
export function heldBy(lists: NoteLists, folder: Folder): string[] {
    return [...withInside(lists.folders, folder.id)].flatMap((id) => [
        `folder:${id}`,
        ...shelfOf(lists, folder.section, id).notes.map((note) => `${note.kind}:${note.id}`),
    ]);
}

export interface Destination {
    /** Null: the top of the section. */
    id: number | null;
    name: string;
    depth: number;
    /** Where the folder is now. */
    here: boolean;
}

/** Where the folder can go: never into itself, and only where this person may add. */
export function destinationsOf({ folders }: NoteLists, folder: Folder): Destination[] {
    const inside = withInside(folders, folder.id);
    const some = folders.filter((one) => one.section === folder.section);
    const known = new Set(some.map(({ id }) => id));
    const parentOf = (one: Folder) =>
        one.parent !== null && known.has(one.parent) ? one.parent : null;
    const under = (parent: number | null, depth: number): Destination[] =>
        some
            .filter((one) => parentOf(one) === parent && !inside.has(one.id))
            .sort((a, b) => a.name.localeCompare(b.name))
            .flatMap((one) => {
                const below = under(one.id, depth + 1);
                const here = one.id === parentOf(folder);
                const allowed = here || (rightsOf(one).add && !one.external);
                // Shown also when it cannot be chosen itself, so that what is in it has its place.
                if (!allowed && !below.length) return [];
                return [{ id: one.id, name: one.name, depth, here }, ...below];
            });
    // A folder that takes its access from the one above has nothing to take it from at the top.
    const top: Destination[] = folder.inherits
        ? []
        : [{ id: null, name: "", depth: 0, here: parentOf(folder) === null }];
    return [...top, ...under(null, top.length)];
}

export type FolderProblem = "offline" | "held" | "failed";

/** Why it did not work, as far as the person can do something about it. */
export function problemOf(error: unknown): FolderProblem {
    if (!(error instanceof ApiError)) return "failed";
    if (error.kind === "offline") return "offline";
    // A team folder with other people's notes in it is not deleted.
    return error.status === 409 ? "held" : "failed";
}

export function createNoteFolders({
    api,
    teamId,
    userId,
    changed,
    anew,
    newId,
}: {
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    userId: string;
    /** The lists are not what they were: they are asked for again. */
    changed: () => Promise<unknown>;
    /** The lists as the server has them now. */
    anew: () => Promise<NoteLists | null>;
    /** A new UUID. */
    newId: () => string;
}) {
    const who = { team_id: teamId, user_id: userId };
    const at = (section: FolderSection) =>
        `/api/v2/note/${section === "mine" ? "personal" : "team"}/folder/`;

    async function change<T>(work: (api: Api) => Promise<T>): Promise<T> {
        if (!api) throw new ApiError("offline");
        try {
            return await work(api);
        } finally {
            // Also after a lost answer. Whether they can be read right now does not matter here.
            void changed().catch(() => {});
        }
    }

    const stars = createTurns();
    /** The folders that were being made when the answer was lost, with what was there before. */
    const lost = new Map<string, Set<string>>();
    /** The id each note was sent with, until the server has given the note. */
    const sent = new Map<string, string>();

    async function server(): Promise<NoteLists> {
        const lists = await anew();
        if (!lists) throw new ApiError("offline");
        return lists;
    }

    /**
     * The server takes no client id for a folder: it makes one for every request. Where an answer
     * was lost, the lists say whether it was made, also at the next try. What was there before is
     * read from the server: the device's copy can be old, and an older folder of the same name
     * would pass for the new one.
     */
    async function makeFolder(
        about: string,
        matching: (lists: NoteLists) => string[],
        send: () => Promise<unknown>
    ): Promise<void> {
        const before = lost.get(about);
        const known = before ?? new Set(matching(await server()));
        const arrived = (lists: NoteLists) => matching(lists).some((id) => !known.has(id));
        if (!before || !arrived(await server())) {
            try {
                await send();
            } catch (error) {
                if (!isUnclear(error)) throw error;
                lost.set(about, known);
                const lists = await anew().catch(() => null);
                if (!lists || !arrived(lists)) throw error;
            }
        }
        lost.delete(about);
    }

    return {
        create(
            section: FolderSection,
            name: string,
            parent: number | null,
            /** For a team folder at the top. One inside another takes that one's. */
            visibility: Visibility | null = null
        ) {
            return change((api) =>
                makeFolder(
                    JSON.stringify([section, name, parent]),
                    (lists) =>
                        lists.folders
                            .filter(
                                (one) =>
                                    one.section === section &&
                                    one.parent === parent &&
                                    one.name === name.trim()
                            )
                            .map((one) => String(one.id)),
                    () =>
                        api.post(at(section), {
                            ...who,
                            name,
                            parent_folder_id: parent,
                            ...(section === "team" && { visibility }),
                        })
                )
            );
        },

        rename(folder: Folder, name: string) {
            return change((api) =>
                api.put(at(folder.section), { ...who, folder_id: folder.id, name })
            );
        },

        move(folder: Folder, parent: number | null) {
            return change((api) =>
                api.put(at(folder.section), {
                    ...who,
                    folder_id: folder.id,
                    parent_folder_id: parent,
                })
            );
        },

        remove(folder: Folder) {
            return change((api) =>
                api
                    .delete(at(folder.section), { ...who, folder_id: String(folder.id) })
                    .catch((error: unknown) => {
                        // Gone already, also when an earlier answer was lost.
                        if (!(error instanceof ApiError) || error.kind !== "not-found")
                            throw error;
                    })
            );
        },

        /** Starred, for this person only, or no longer. */
        async star(one: Starred, on: boolean) {
            if (!api) throw new ApiError("offline");
            // One after the other: what was tapped last is what stays.
            await stars(starredKey(one), async () => {
                const folder = one.kind === "folder";
                const path = `/api/v2/note/favorite/${folder ? "folder/" : ""}`;
                const what: Record<string, string> = folder
                    ? { folder_id: one.id }
                    : { note_id: one.id, note_type: String(NOTE_TYPES[one.noteKind]) };
                if (on) await api.post(path, { ...who, ...what });
                else {
                    await api.delete(path, { ...who, ...what }).catch((error: unknown) => {
                        // Already taken away, on another device.
                        if (!(error instanceof ApiError) || error.kind !== "not-found")
                            throw error;
                    });
                }
            });
        },

        /**
         * An empty note, in a folder or at the top of My Notes. Its id. Sent again after a lost
         * answer it goes with the same client id, so the server makes it once.
         */
        newNote(title: string, folder: number | null): Promise<string> {
            return change(async (api) => {
                const about = JSON.stringify([title, folder]);
                const key = sent.get(about) ?? newId();
                sent.set(about, key);
                try {
                    const made = await api.post<{ noteId?: unknown }>("/api/v2/note/personal/", {
                        ...who,
                        correlation_id: key,
                        title,
                        folder_id: folder,
                        // What the web app begins a note with.
                        body: [{ type: "paragraph", content: [], children: [] }],
                    });
                    if (typeof made?.noteId !== "number") throw new ApiError("rejected");
                    sent.delete(about);
                    return String(made.noteId);
                } catch (error) {
                    // The note of this id is gone: the next one is a new note. After anything
                    // else the id stays: an earlier send of it may have made the note.
                    const gone =
                        error instanceof ApiError && [409, 410].includes(error.status ?? 0);
                    if (gone) sent.delete(about);
                    throw error;
                }
            });
        },
    };
}

export type NoteFolders = ReturnType<typeof createNoteFolders>;
