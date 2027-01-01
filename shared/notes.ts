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
    /** Of a task's note: its project. */
    project?: number;
    /** Of a task's note: the task that stands for the nearest milestone above or at it. */
    milestone?: number;
}

export interface NoteProject {
    id: number;
    /** "" when the server did not name it. */
    name: string;
}

export interface NoteMilestone {
    /** The id of its own task. */
    id: number;
    title: string;
    /** Closed or rejected: not listed until asked for, as on the web. */
    closed: boolean;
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
    /** Of the task notes. Not in a copy that an older app kept: those notes are one list. */
    projects?: NoteProject[];
    milestones?: NoteMilestone[];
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

/**
 * The project and the milestone of a task's note. The milestone is the nearest of the note's own
 * task and the tasks above it, which the server lists from the top down (the web's folders).
 */
function filing(
    row: Raw,
    projects: Map<number, NoteProject>,
    milestones: Map<number, NoteMilestone & { status: string }>
): Pick<NoteRow, "project" | "milestone"> {
    const project = numberOf(row.projectId);
    if (project === null) return {};
    const name = text(row.projectName) || (projects.get(project)?.name ?? "");
    projects.set(project, { id: project, name });
    // A server without the whole chain still names the task above.
    const above = Array.isArray(row.ancestors)
        ? row.ancestors.filter(isRow)
        : [
              {
                  taskId: row.parentTaskId,
                  title: row.parentTaskTitle,
                  isMilestone: row.parentTaskIsMilestone,
              },
          ];
    const own = {
        taskId: row.taskId,
        title: row.taskTitle,
        isMilestone: row.isMilestone,
        status: row.taskStatus,
    };
    let milestone: number | undefined;
    for (const task of [...above, own] as Raw[]) {
        const id = numberOf(task.taskId);
        if (id === null || task.isMilestone !== true) continue;
        const known = milestones.get(id);
        const status = known?.status || text(task.status);
        milestones.set(id, {
            id,
            title: known?.title || text(task.title),
            status,
            closed: status === "Closed" || status === "Rejected",
        });
        milestone = id;
    }
    return { project, ...(milestone !== undefined && { milestone }) };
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
    const projects = new Map<number, NoteProject>();
    const milestones = new Map<number, NoteMilestone & { status: string }>();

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
                ...(section === "task" && filing(row, projects, milestones)),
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
        projects: [...projects.values()],
        milestones: [...milestones.values()].map(({ id, title, closed }) => ({
            id,
            title,
            closed,
        })),
    };
}

export interface ShelfFolder extends Folder {
    /** The notes in it and in its own folders. */
    count: number;
}

/** A note and how far it is moved in below the one it belongs to. */
export type ShelfNote = NoteRow & { depth: number };

const latestFirst = (notes: NoteRow[]) => notes.sort((a, b) => b.at - a.at);

/**
 * The notes, which come latest first, each followed by the notes that belong to it. One whose
 * parent is not among them stands at the top. `keep` says which of the top ones are wanted.
 */
function nested(notes: NoteRow[]): (keep?: (note: NoteRow) => boolean) => ShelfNote[] {
    const known = new Set(notes.map(({ id }) => id));
    const under = new Map<string | null, NoteRow[]>();
    for (const note of notes) {
        const parent = note.parent !== null && known.has(note.parent) ? note.parent : null;
        const some = under.get(parent);
        if (some) some.push(note);
        else under.set(parent, [note]);
    }
    const withOwn = (note: NoteRow, depth = 0): ShelfNote[] => [
        { ...note, depth },
        ...(under.get(note.id) ?? []).flatMap((one) => withOwn(one, depth + 1)),
    ];
    return (keep = () => true) => (under.get(null) ?? []).filter(keep).flatMap((n) => withOwn(n));
}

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
    const filed = nested(latestFirst(notes.filter((note) => note.section === section)));
    const some = folders.filter((one) => one.section === section);
    const there = new Set(some.map(({ id }) => id));
    const placeOf = (id: number | null) => (id !== null && there.has(id) ? id : null);
    const notesIn = (id: number | null) => filed((note) => placeOf(note.folder) === id);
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

/** A project, a milestone or a chat that has notes, and how many. */
export interface NoteGroup<Id> {
    id: Id;
    name: string;
    count: number;
}

/** In the order of `notes`: the one with the latest note first. */
function groupsOf<Id>(
    notes: NoteRow[],
    idOf: (note: NoteRow) => Id | undefined,
    nameOf: (id: Id, note: NoteRow) => string
): NoteGroup<Id>[] {
    const groups = new Map<Id, NoteGroup<Id>>();
    for (const note of notes) {
        const id = idOf(note);
        if (id === undefined) continue;
        const group = groups.get(id);
        if (group) group.count += 1;
        else groups.set(id, { id, name: nameOf(id, note), count: 1 });
    }
    return [...groups.values()];
}

const taskNotes = ({ notes }: NoteLists) =>
    latestFirst(notes.filter((note) => note.section === "task"));
const closedOf = ({ milestones = [] }: NoteLists) =>
    new Set(milestones.filter((one) => one.closed).map(({ id }) => id));
const namesOf = (all: { id: number; name: string }[]) =>
    new Map(all.map(({ id, name }) => [id, name]));

/**
 * The projects that have task notes. Without `showClosed` the notes of closed milestones are not
 * counted, and a project with nothing else is left out; `closed` says how many milestones that is.
 * `notes` are those the server files in no project.
 */
export function taskProjects(
    lists: NoteLists,
    showClosed: boolean
): { projects: NoteGroup<number>[]; notes: ShelfNote[]; closed: number } {
    const closed = closedOf(lists);
    const all = taskNotes(lists);
    const hidden = (note: NoteRow) => note.milestone !== undefined && closed.has(note.milestone);
    const names = namesOf(lists.projects ?? []);
    return {
        projects: groupsOf(
            showClosed ? all : all.filter((note) => !hidden(note)),
            (note) => note.project,
            (id) => names.get(id) ?? ""
        ),
        notes: nested(all.filter((note) => note.project === undefined))(),
        closed: new Set(all.filter(hidden).map((note) => note.milestone)).size,
    };
}

/** One project: its milestones, the closed ones last, and the notes that are in none. */
export function projectNotes(
    lists: NoteLists,
    project: number,
    showClosed: boolean
): {
    milestones: (NoteGroup<number> & { closed: boolean })[];
    notes: ShelfNote[];
    closed: number;
} {
    const closed = closedOf(lists);
    const here = taskNotes(lists).filter((note) => note.project === project);
    const titles = namesOf((lists.milestones ?? []).map(({ id, title }) => ({ id, name: title })));
    const found = groupsOf(
        here,
        (note) => note.milestone,
        (id) => titles.get(id) ?? ""
    ).map((one) => ({ ...one, closed: closed.has(one.id) }));
    return {
        milestones: [
            ...found.filter((one) => !one.closed),
            ...(showClosed ? found.filter((one) => one.closed) : []),
        ],
        notes: nested(here.filter((note) => note.milestone === undefined))(),
        closed: found.filter((one) => one.closed).length,
    };
}

export const milestoneNotes = (lists: NoteLists, project: number, milestone: number) =>
    nested(
        taskNotes(lists).filter((note) => note.project === project && note.milestone === milestone)
    )();

const chatNotes = ({ notes }: NoteLists) =>
    latestFirst(notes.filter((note) => note.section === "chat"));
const chatOf = (note: NoteRow) => note.link?.chatId ?? "";

/** The chats that have notes, the one written in last first. */
export function noteChats(lists: NoteLists): (NoteGroup<string> & { kind: string })[] {
    const kinds = new Map<string, string>();
    return groupsOf(chatNotes(lists), chatOf, (id, note) => {
        kinds.set(id, note.link?.chatType ?? "gm");
        return note.place;
    }).map((one) => ({ ...one, kind: kinds.get(one.id)! }));
}

export const notesOfChat = (lists: NoteLists, chat: string) =>
    nested(chatNotes(lists).filter((note) => chatOf(note) === chat))();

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
