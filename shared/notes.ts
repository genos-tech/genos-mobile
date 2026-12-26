/**
 * The lists of notes on the device: everything this person can open, with the folders. One answer,
 * kept whole, so the tab, a folder and the search show it at once and also without a network. The
 * notes themselves are not in it: they open in the editor of the web app.
 */
import { type Api, ApiError } from "./api";
import type { NoteKind } from "./links";
import type { Page } from "./tasks";

/** Where a note is found, in the order of the tab. */
export const SECTIONS = ["mine", "team", "task", "shared", "chat"] as const;
export type Section = (typeof SECTIONS)[number];
export const isSection = (value: unknown): value is Section => SECTIONS.includes(value as Section);

export interface NoteRow {
    id: string;
    kind: NoteKind;
    section: Section;
    /** "" for a note without a title. */
    title: string;
    folder: number | null;
    /** The note it stands under. */
    parent: string | null;
    /** The folder, task, chat or person it belongs to. "" when the section says it all. */
    place: string;
    /** When it was last changed, or last opened for a recent one. */
    at: number;
    /** Where it belongs, as a link to it needs it: of a task's or a chat's note. */
    link?: Record<string, string>;
}

export interface Folder {
    id: number;
    section: "mine" | "team";
    name: string;
    parent: number | null;
    /** What this person is in a team folder, as the server numbers it: 1 owns it. */
    role?: number;
    /** Another team shared it with this one. */
    external?: boolean;
    /** It takes its access from the folder above it. */
    inherits?: boolean;
}

export interface NoteLists {
    notes: NoteRow[];
    folders: Folder[];
    /** The last ones this person opened, on any device. */
    recent: NoteRow[];
}

type Raw = Record<string, unknown>;
const KINDS: Record<number, NoteKind> = { 1: "personal", 2: "task", 3: "chat" };

const isRow = (value: unknown): value is Raw => value !== null && typeof value === "object";
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);
const time = (value: unknown): number => Date.parse(text(value)) || 0;
export const keyOf = ({ kind, id }: Pick<NoteRow, "kind" | "id">) => `${kind}:${id}`;

/** The web's address of a note of a task or a chat needs more than the note's id. */
function linkOf(row: Raw, section: Section): { link?: Record<string, string> } {
    const chat = { 1: "dm", 2: "gm", 3: "pm", 4: "mdm" }[numberOf(row.chatType) ?? 0] ?? "gm";
    const link: Record<string, unknown> =
        section === "task"
            ? { projectId: row.projectId, taskId: row.taskId }
            : section === "chat"
              ? { chatType: chat, chatId: row.chatId, threadId: row.threadId ?? "0" }
              : {};
    const found = Object.entries(link).filter(
        ([, value]) => value !== undefined && value !== null
    );
    return found.length
        ? { link: Object.fromEntries(found.map(([name, value]) => [name, String(value)])) }
        : {};
}

function listOf(value: unknown): Raw[] {
    if (!Array.isArray(value)) throw new Error("not a list of notes");
    return value.filter(isRow);
}

function placeIn(row: Raw, section: Section, folders: Map<number, Folder>): string {
    if (section === "task") {
        return [text(row.displayId), text(row.taskTitle)].filter(Boolean).join(" ");
    }
    if (section === "chat") return text(row.chatName);
    if (section === "shared") return text(row.ownerName);
    return folders.get(numberOf(row.folderId) ?? -1)?.name ?? "";
}

/** Each, in order, with no more of them on their way than `atOnce`. */
async function inTurns<T, R>(all: T[], atOnce: number, run: (one: T) => Promise<R>): Promise<R[]> {
    const results: R[] = [];
    let next = 0;
    const work = async () => {
        while (next < all.length) {
            const index = next++;
            results[index] = await run(all[index]!);
        }
    };
    await Promise.all(Array.from({ length: Math.min(atOnce, all.length) }, work));
    return results;
}

export async function loadNotes(
    api: Api,
    teamId: string,
    userId: string,
    atOnce = 8
): Promise<NoteLists> {
    const ask = (list: string) =>
        api
            .get<unknown>(`/api/v2/note/${list}/`, { team_id: teamId, user_id: userId })
            .catch((error: unknown) => {
                // One list that is not for this person does not hide the others.
                if (error instanceof ApiError && error.kind === "forbidden") return [];
                throw error;
            });
    const [mine, team, task, shared, chat, myFolders, teamFolders, recent] = await inTurns(
        [
            "personal/meta",
            "team/meta",
            "task/meta",
            "personal/shared/meta",
            "chat/meta",
            "personal/folder",
            "team/folder",
            "recent/meta",
        ],
        atOnce,
        ask
    );

    const foldersOf = (value: unknown, section: Folder["section"]) =>
        listOf(value).flatMap((row): Folder[] => {
            const id = numberOf(row.folderId);
            const parent = numberOf(row.parentFolderId);
            if (id === null) return [];
            const role = numberOf(row.myRoleId);
            return [
                {
                    id,
                    section,
                    name: text(row.name),
                    parent,
                    ...(role !== null && { role }),
                    ...(row.isExternal === true && { external: true }),
                    ...(section === "team" && row.visibility === null && { inherits: true }),
                },
            ];
        });
    const folders = [...foldersOf(myFolders, "mine"), ...foldersOf(teamFolders, "team")];
    const byId = new Map(folders.map((folder) => [folder.id, folder]));

    const rowOf = (row: Raw, section: Section): NoteRow[] => {
        const id = numberOf(row.noteId);
        const kind = KINDS[numberOf(row.noteType) ?? 0];
        if (id === null || !kind) return [];
        const parent = numberOf(row.parentNoteId);
        return [
            {
                id: String(id),
                kind,
                section,
                title: text(row.title).trim(),
                folder: numberOf(row.folderId),
                parent: parent === null ? null : String(parent),
                place: placeIn(row, section, byId),
                at: time(row.tsUpdated),
                ...linkOf(row, section),
            },
        ];
    };
    // Someone's own note in a folder of the team can be in more than one list: the first one has it.
    const notes = new Map<string, NoteRow>();
    for (const [value, section] of [
        [team, "team"],
        [mine, "mine"],
        [task, "task"],
        [shared, "shared"],
        [chat, "chat"],
    ] as const) {
        for (const note of listOf(value).flatMap((row) => rowOf(row, section))) {
            if (!notes.has(keyOf(note))) notes.set(keyOf(note), note);
        }
    }

    const opened = isRow(recent) && !Array.isArray(recent) ? recent : {};
    const recents = (
        [
            ["personalNotes", "mine"],
            ["taskNotes", "task"],
            ["chatNotes", "chat"],
        ] as const
    ).flatMap(([field, section]) =>
        listOf(opened[field] ?? []).flatMap((row) =>
            rowOf(row, section).map((note) => ({
                // It says less about a note than the list the note is in.
                ...(notes.get(keyOf(note)) ?? note),
                at: time(row.tsOpenedAt),
            }))
        )
    );
    return {
        notes: [...notes.values()],
        folders,
        recent: recents.sort((a, b) => b.at - a.at),
    };
}

export interface ShelfFolder extends Folder {
    /** The notes in it and in its own folders. */
    count: number;
}

/** A note and how far it is moved in below the one it belongs to. */
export type ShelfNote = NoteRow & { depth: number };

/**
 * What stands in a section, or in one folder of it: its folders by name, then its notes, the
 * latest first, each with the notes that belong to it. What belongs to something this person does
 * not see stands at the top.
 */
export function shelfOf(
    { notes, folders }: NoteLists,
    section: Section,
    folder: number | null
): { folders: ShelfFolder[]; notes: ShelfNote[] } {
    const mine = notes.filter((note) => note.section === section).sort((a, b) => b.at - a.at);
    const known = new Set(mine.map(({ id }) => id));
    const under = new Map<string | null, NoteRow[]>();
    for (const note of mine) {
        const parent = note.parent !== null && known.has(note.parent) ? note.parent : null;
        under.set(parent, [...(under.get(parent) ?? []), note]);
    }
    const some = folders.filter((one) => one.section === section);
    const there = new Set(some.map(({ id }) => id));
    const placeOf = (id: number | null) => (id !== null && there.has(id) ? id : null);

    const withOwn = (note: NoteRow, depth = 0): ShelfNote[] => [
        { ...note, depth },
        ...(under.get(note.id) ?? []).flatMap((one) => withOwn(one, depth + 1)),
    ];
    const notesIn = (id: number | null) =>
        (under.get(null) ?? [])
            .filter((note) => placeOf(note.folder) === id)
            .flatMap((note) => withOwn(note));
    const foldersIn = (id: number | null) => some.filter((one) => placeOf(one.parent) === id);
    const countIn = (id: number): number =>
        foldersIn(id).reduce((sum, one) => sum + countIn(one.id), notesIn(id).length);

    return {
        folders: foldersIn(folder)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((one) => ({ ...one, count: countIn(one.id) })),
        notes: notesIn(folder),
    };
}

/** The notes whose title or place has every one of the words, the latest first. */
export function findNotes({ notes }: NoteLists, query: string): NoteRow[] {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return notes
        .filter(({ title, place }) => {
            const all = `${title} ${place}`.toLocaleLowerCase();
            return words.every((word) => all.includes(word));
        })
        .sort((a, b) => b.at - a.at);
}

export interface NoteStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const MARK = "notes";
const LOADING: Page<never> = { status: "loading", value: null, asOf: null };

export function createNotes({
    store,
    load,
    now = Date.now,
    onError = () => {},
}: {
    store: NoteStore;
    /** Null in a build with no servers. */
    /** `atOnce`: how many requests may be on their way together. */
    load: ((atOnce?: number) => Promise<NoteLists>) | null;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    let page: Page<NoteLists> = LOADING;
    let offline = false;
    let stopped = false;
    let watching = 0;
    let opening: Promise<void> | null = null;
    let running: Promise<void> | null = null;
    /** How often the server has told the lists. */
    let told = 0;
    const listeners = new Set<() => void>();

    function set(next: Page<NoteLists>) {
        if (stopped) return;
        page = next;
        listeners.forEach((listener) => listener());
    }
    const fail = () => {
        if (page.value === null) set({ ...LOADING, status: "failed" });
    };

    /** The device's copy, once. */
    const open = () =>
        (opening ??= store
            .mark(MARK)
            .then((kept) => {
                if (kept === null || page.value) return;
                const { at, value } = JSON.parse(kept) as { at: number; value: NoteLists };
                set({ status: "ready", value, asOf: at });
            })
            .catch(onError));

    /** `quiet`: nobody waits for it, so a failure is left for the screen's own request. */
    async function ask(atOnce?: number, quiet = false) {
        await open();
        if (!load) return fail();
        const at = now();
        try {
            const value = await load(atOnce);
            if (stopped) return;
            told += 1;
            // The same lists keep their identity, so nothing is drawn again.
            const same = JSON.stringify(value) === JSON.stringify(page.value);
            set({ status: "ready", value: same ? page.value : value, asOf: at });
            // They are on the screen. That the device cannot keep them is no reason to hide them.
            await store.setMark(MARK, JSON.stringify({ at, value })).catch(onError);
        } catch (error) {
            onError(error);
            if (!quiet || watching) fail();
        }
    }

    const refresh = (atOnce?: number, quiet?: boolean): Promise<void> => {
        if (stopped) return Promise.resolve();
        return (running ??= ask(atOnce, quiet).finally(() => {
            running = null;
        }));
    };

    return {
        get: () => page,
        isOffline: () => offline,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        refresh: () => refresh(),

        /** Something was changed: a request that is on its way may not know it yet. */
        async changed() {
            await running;
            await refresh();
        },

        /**
         * The lists as the server has them now, asked for after any request already on its way.
         * Null when it did not answer: for what must not go by the device's copy.
         */
        async anew(): Promise<NoteLists | null> {
            await open();
            await running;
            const before = told;
            await refresh(undefined, true);
            return told > before ? page.value : null;
        },

        /**
         * The lists, when the server told them no longer ago than this: asked for only if the
         * copy is older, and with few requests at once, as nobody waits for them. Null when it
         * did not answer.
         */
        async fresh(maxAge: number): Promise<NoteLists | null> {
            const recent = () => page.asOf !== null && now() - page.asOf < maxAge;
            await open();
            if (!recent()) await refresh(2, true);
            return recent() ? page.value : null;
        },

        /** While the lists are on a screen: asked for now, and with every new connection. */
        watch() {
            watching += 1;
            void refresh();
            let on = true;
            return () => {
                if (on) watching -= 1;
                on = false;
            };
        },

        /** The person asked for another try: the screen shows that it is under way. */
        retry() {
            if (page.status === "failed") set(LOADING);
            return refresh();
        },

        onConnected() {
            offline = false;
            listeners.forEach((listener) => listener());
            return watching ? refresh() : Promise.resolve();
        },

        /** There has been no connection for a while. */
        onOffline() {
            offline = true;
            if (watching && !running) fail();
            listeners.forEach((listener) => listener());
        },

        stop() {
            stopped = true;
        },
    };
}

export type Notes = ReturnType<typeof createNotes>;
