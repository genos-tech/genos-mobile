/**
 * One search over chats, tasks, notes and to-dos. The device's finds are made at once, also without
 * a connection; the server's are asked for a moment later, by words only, so no AI is asked. The
 * server's order is kept: nothing is ranked here.
 */
import { type Api, ApiError } from "./api";
import type { NoteKind } from "./links";
import { findNotes, type NoteLists } from "./notes";
import type { Project } from "./projects";
import { excerpt, fits, type Part, plain, wordsOf } from "./search";
import { finds } from "./task-list";
import { type Status, STATUSES, type TaskPage, type TaskRow } from "./task-server";
import { titleText } from "./todo-list";
import { plainNotes } from "./todo-notes";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** What the search is narrowed to. A tab opens it with its own kind. */
export const SCOPES = ["all", "chats", "tasks", "notes", "todos", "people"] as const;
export type Scope = (typeof SCOPES)[number];
export const isScope = (value: unknown): value is Scope => SCOPES.includes(value as Scope);

/** One thing that was found, was opened lately or is a favorite. */
export type Found =
    | { kind: "chat"; id: string }
    | { kind: "thread"; id: string; rootId: string }
    | {
          kind: "task";
          id: string;
          /** "" where it is not known. */
          displayId: string;
          title: string;
          status: Status | null;
          milestone: boolean;
          /** "" where it is not known. */
          project: string;
          /** The words around a find. */
          line?: Part[];
      }
    | {
          kind: "note";
          id: string;
          noteKind: NoteKind;
          title: string;
          place: string;
          line?: Part[];
      }
    | { kind: "folder"; id: string; section: "mine" | "team"; title: string }
    /** `done`: null where it is not known, as with one that only the server found. */
    | { kind: "todo"; id: string; title: string; day: string; done: boolean | null; line?: Part[] }
    | { kind: "project"; id: string; title: string };

export function foundKey(found: Found): string {
    if (found.kind === "note") return `note:${found.noteKind}:${found.id}`;
    if (found.kind === "thread") return `thread:${found.id}:${found.rootId}`;
    return `${found.kind}:${found.id}`;
}

/** The kind of the search's scope that this belongs to. */
export function scopeOf({ kind }: Found): Exclude<Scope, "all" | "people"> {
    if (kind === "chat" || kind === "thread") return "chats";
    if (kind === "note" || kind === "folder") return "notes";
    return kind === "todo" ? "todos" : "tasks";
}

export const inScope = (found: Found, scope: Scope): boolean =>
    scope === "all" || scopeOf(found) === scope;

/* Task ids. */

const DASHED = /^#?([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,9})$/;
/** As the web also reads them: "mip 12", "MIP - 12" and "mip12". */
const LOOSE = [
    /^#?\s*([A-Za-z][A-Za-z0-9]{1,5})(?:\s*-\s*|\s+)(\d{1,9})$/,
    /^#?([A-Za-z]{2,6})(\d{1,9})$/,
];

/**
 * The task id that a question consists of, such as "MIP-890", or null. `written`: it is written
 * as an id, so the screen keeps a place for that task while it is looked up.
 */
export function idOf(query: string): { id: string; written: boolean } | null {
    const text = query.normalize("NFKC").trim();
    const dashed = DASHED.exec(text);
    const match = dashed ?? LOOSE.map((pattern) => pattern.exec(text)).find(Boolean);
    return match
        ? { id: `${match[1]!.toUpperCase()}-${Number(match[2])}`, written: !!dashed }
        : null;
}

/* What the device has. */

/** The tasks of the pages that the device keeps, one for each, from the newest page first. */
export function keptTasks(pages: { key: string; value: unknown }[]): {
    tasks: TaskRow[];
    projects: Project[];
} {
    const tasks = new Map<string, TaskRow>();
    let projects: Project[] = [];
    const add = (row: TaskRow | undefined) => {
        if (row && typeof row.id === "string" && !tasks.has(row.id)) tasks.set(row.id, row);
    };
    const each = (rows: unknown) => Array.isArray(rows) && (rows as TaskRow[]).forEach(add);
    for (const { key, value } of pages) {
        if (key === "mine") each(value);
        else if (key === "projects") projects = Array.isArray(value) ? (value as Project[]) : [];
        else if (key.startsWith("project:")) each((value as { rows?: unknown } | null)?.rows);
        else if (key.startsWith("task:")) {
            const page = value as Partial<TaskPage> | null;
            add(page?.task);
            each(page?.children);
        }
    }
    const names = new Map(projects.map(({ id, name }) => [id, name]));
    return {
        projects,
        tasks: [...tasks.values()].map((row) =>
            row.projectName || row.projectId === null
                ? row
                : { ...row, projectName: names.get(row.projectId) ?? "" }
        ),
    };
}

export const taskFound = (row: TaskRow): Found => ({
    kind: "task",
    id: row.id,
    displayId: row.displayId,
    title: row.title,
    status: row.status,
    milestone: row.isMilestone,
    project: row.projectName,
});

/** A to-do as the search reads it. */
export interface Writable {
    id: string;
    day: string;
    title: string;
    notes: unknown[] | null;
    done: boolean;
}

export function todoFound(todo: Writable): Found {
    const { id, day, done } = todo;
    return { kind: "todo", id, title: titleText(todo.title), day, done };
}

export interface Device {
    tasks: TaskRow[];
    projects: Project[];
    notes: NoteLists | null;
    todos: Writable[];
}

/** The projects, tasks, notes and to-dos of the device that have every word. */
export function deviceFinds(query: string, { tasks, projects, notes, todos }: Device) {
    const words = wordsOf(query);
    if (!words.length) return { projects: [], tasks: [], notes: [], todos: [] };
    return {
        projects: projects
            .filter(({ name }) => fits(name, words))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(({ id, name }): Found => ({ kind: "project", id: String(id), title: name })),
        // The unfinished ones first, and the latest of each.
        tasks: tasks
            .filter((row) => finds(row, query))
            .sort(
                (a, b) =>
                    Number(isDone(a.status)) - Number(isDone(b.status)) ||
                    Number(b.id) - Number(a.id)
            )
            .map(taskFound),
        notes: (notes ? findNotes(notes, query) : []).map(
            ({ id, kind, title, place }): Found => ({
                kind: "note",
                id,
                noteKind: kind,
                title,
                place,
            })
        ),
        todos: todos
            .filter((todo) =>
                fits(`${titleText(todo.title)} ${plainNotes(todo.notes) ?? ""}`, words)
            )
            .sort((a, b) => Number(a.done) - Number(b.done) || b.day.localeCompare(a.day))
            .map(todoFound),
    };
}

const isDone = (status: Status) => status === "Closed" || status === "Rejected";

/* What the server has. */

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object";
const text = (value: unknown): string =>
    typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
const statusOf = (value: unknown): Status | null =>
    STATUSES.includes(value as Status) ? (value as Status) : null;

const KINDS: readonly NoteKind[] = ["personal", "task", "chat"];

/** The words around the find, unless they only say the title again. */
function lineOf(row: Row, words: string[], title: string): Part[] | undefined {
    // Someone this person has blocked wrote them.
    const source = row.fromBlocked === true ? "" : text(row.snippet).trim();
    if (!source || plain(title).includes(plain(source))) return undefined;
    const terms = Array.isArray(row.matched_terms) ? row.matched_terms : [];
    const all = [...words, ...terms.flatMap((term) => wordsOf(text(term)))];
    return (
        excerpt(
            source,
            all.filter((word) => fits(source, [word]))
        ) ?? undefined
    );
}

function serverFound(row: Row, words: string[]): Found | null {
    const title = text(row.title);
    const line = lineOf(row, words, title);
    switch (row.entity_type) {
        case "task":
        case "milestone": {
            const id = text(row.task_id);
            return id
                ? {
                      kind: "task",
                      id,
                      displayId: text(row.task_display_id),
                      title,
                      status: statusOf(row.task_status),
                      milestone: row.entity_type === "milestone",
                      project: "",
                      line,
                  }
                : null;
        }
        case "note": {
            const id = text(row.note_id);
            const noteKind = KINDS.find((kind) => kind === row.note_type);
            const path = Array.isArray(row.context_path) ? row.context_path : [];
            return id && noteKind
                ? {
                      kind: "note",
                      id,
                      noteKind,
                      title,
                      place: path.map(text).filter(Boolean).join(" › "),
                      line,
                  }
                : null;
        }
        case "note_folder": {
            const id = text(row.folder_id);
            const scope = row.folder_scope;
            return id && (scope === "personal" || scope === "team")
                ? { kind: "folder", id, section: scope === "team" ? "team" : "mine", title }
                : null;
        }
        case "todo": {
            const [, day, id] =
                /^todo:(\d{4}-\d{2}-\d{2}):item:(\d+)$/.exec(text(row.entity_id)) ?? [];
            return day && id ? { kind: "todo", id, title, day, done: null, line } : null;
        }
        default:
            return null;
    }
}

export function readFinds(answer: unknown, query: string): Found[] {
    const rows = isRow(answer) && Array.isArray(answer.results) ? answer.results : null;
    if (!rows) throw new ApiError("server");
    const words = wordsOf(query);
    return rows.filter(isRow).flatMap((row) => serverFound(row, words) ?? []);
}

/** The answer of the lookup of one task by its id. */
export function lookedUp(answer: unknown): Found | null {
    const row = isRow(answer) ? answer : null;
    const id = text(row?.taskId);
    if (!row || !id) return null;
    const status = isRow(row.status) ? row.status.status : row.status;
    return {
        kind: "task",
        id,
        displayId: text(row.displayId),
        title: text(row.title),
        status: statusOf(status),
        milestone: row.isMilestone === true,
        project: text(row.projectName),
    };
}

/** What the server is asked for in each scope. Messages are asked for on their own. */
const ENTITIES: Record<Scope, string[]> = {
    all: ["task", "milestone", "note", "note_folder", "todo"],
    chats: [],
    tasks: ["task", "milestone"],
    notes: ["note", "note_folder"],
    todos: ["todo"],
    // People are asked for where a chat is started, not from the search.
    people: [],
};

export interface FinderState {
    /** What was asked, or "" for nothing. */
    query: string;
    /** The server's finds for `query`, in its order. */
    items: Found[];
    /** As of the message search: "none" is a build with no servers, or nothing to ask for. */
    server: "asking" | "done" | "partly" | "short" | "offline" | "failed" | "none";
    /** The task that the question names by its id. Null: it names none, or it is not asked. */
    named: Found | "asking" | "none" | "failed" | null;
}

export interface FinderOptions {
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    scope: Scope;
    onError?: (error: unknown) => void;
}

/** Typing pauses this long before the server is asked, as for messages. */
const SERVER_MS = 400;
const IDLE: FinderState = { query: "", items: [], server: "none", named: null };

export function createFinder({ api, teamId, scope, onError = () => {} }: FinderOptions) {
    const entities = ENTITIES[scope];
    let state = IDLE;
    const listeners = new Set<() => void>();
    /** Changes with every question, so an answer to an older one is left alone. */
    let turn = 0;
    let timer: number | undefined;

    function publish(change: Partial<FinderState>) {
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }

    const offlineOr = (error: unknown) => {
        if (error instanceof ApiError && error.kind === "offline") return "offline" as const;
        onError(error);
        return "failed" as const;
    };

    async function askSearch(from: Api, query: string, mine: number) {
        try {
            const answer = await from.post<Row>("/api/v2/search/", {
                query,
                team_id: teamId,
                entity_types: entities,
                limit: 20,
                // Words only: it is quick, and no AI is asked for it.
                use_vector: false,
                min_score_ratio: 0.5,
                min_score: 0.01,
            });
            const items = readFinds(answer, query);
            if (mine !== turn) return;
            const server =
                answer.degraded === true ? "short" : answer.indexing === true ? "partly" : "done";
            publish({ items: together(state.items, items), server });
        } catch (error) {
            const server = offlineOr(error);
            if (mine === turn) publish({ server });
        }
    }

    async function askId(from: Api, id: string, mine: number) {
        try {
            const answer = await from.get<unknown>("/api/v2/search/taskByDisplayId/", {
                team_id: teamId,
                display_id: id,
            });
            if (mine === turn) publish({ named: lookedUp(answer) ?? "none" });
        } catch (error) {
            const gone = error instanceof ApiError && error.kind === "not-found";
            if (!gone && offlineOr(error) === "failed") {
                if (mine === turn) publish({ named: "failed" });
            } else if (mine === turn) publish({ named: gone ? "none" : null });
        }
    }

    function start(query: string) {
        clearTimeout(timer);
        const mine = (turn += 1);
        // Asked again, such as with a connection back: what is there stays where it is.
        const same = query === state.query;
        const id = scope === "all" || scope === "tasks" ? idOf(query) : null;
        const asks = !!api && entities.length > 0;
        publish({
            query,
            items: same ? state.items : [],
            server: asks ? "asking" : "none",
            named: api && id ? "asking" : null,
        });
        if (!api || (!asks && !id)) return;
        timer = setTimeout(() => {
            if (asks) void askSearch(api, query, mine);
            if (id) void askId(api, id.id, mine);
        }, SERVER_MS);
    }

    return {
        get: (): FinderState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        ask(typed: string) {
            const query = typed.trim();
            if (query === state.query) return;
            if (query) return start(query);
            clearTimeout(timer);
            turn += 1;
            publish(IDLE);
        },

        /** The same question once more, such as with a connection again. */
        again() {
            if (state.query) start(state.query);
        },

        close() {
            clearTimeout(timer);
            turn += 1;
        },
    };
}

export type Finder = ReturnType<typeof createFinder>;

/** In the order they came: what is there keeps its place, and what is new goes to the end. */
function together(before: Found[], now: Found[]): Found[] {
    const byKey = new Map(now.map((found) => [foundKey(found), found]));
    const kept = before.flatMap((found) => byKey.get(foundKey(found)) ?? []);
    const known = new Set(kept.map(foundKey));
    return [...kept, ...now.filter((found) => !known.has(foundKey(found)))];
}
