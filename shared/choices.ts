/**
 * Where the person was and what they chose: the tab, the filters, the open sections, the last
 * project. One mark of the team's database, so it is per team and person and goes at sign-out. It
 * holds names and ids only, never anything typed.
 *
 * It is read once, before the first screen is drawn, and from then on answers at once. A kept
 * value that means nothing any more is the value of a new device. Whether a kept project, folder or
 * tag is still there is for the screen that shows it to say.
 */
import type { ChatFilter } from "./chat-row";
import { isSection, type Section } from "./notes";
import type { TaskFilter } from "./task-list";
import type { TagFilter } from "./todo-list";

export const TAB_NAMES = ["inbox", "chats", "tasks", "notes"] as const;
export type TabName = (typeof TAB_NAMES)[number];
/** The parts of the Tasks tab, in their order. */
export const PARTS = ["todo", "mine", "projects"] as const;
export type Part = (typeof PARTS)[number];
export type InboxFilter = "all" | "unread";
/** A section of the notes, or a folder in it. */
export type NotesPlace = { section: Section; folder: number | null };
export type TodoOpen = { coming: boolean; done: boolean; earlier: boolean };

export interface Choices {
    tab: TabName;
    /** When the app was last in front. Null: never. */
    seenAt: number | null;
    part: Part;
    chatFilter: ChatFilter;
    inboxFilter: InboxFilter;
    myTasks: TaskFilter;
    /** By `projectKey`, the one set last at the end; only those that are narrowed. */
    projectFilters: Readonly<Record<string, TaskFilter>>;
    todoTag: TagFilter;
    todoOpen: TodoOpen;
    /** The last project chosen or opened. */
    project: number | null;
    /** Null: the first screen of the Notes tab. */
    notes: NotesPlace | null;
}

export const NEW_CHOICES: Choices = {
    tab: "chats",
    seenAt: null,
    part: "todo",
    chatFilter: "all",
    inboxFilter: "all",
    myTasks: "all",
    projectFilters: {},
    todoTag: "all",
    todoOpen: { coming: false, done: false, earlier: false },
    project: null,
    notes: null,
};

/** After this long away, the news matters more than where one stopped. */
export const AWAY_MS = 8 * 60 * 60_000;
export const wasLongAway = (seenAt: number | null, now: number): boolean =>
    seenAt !== null && now - seenAt > AWAY_MS;
/** The tab the app opens on. */
export const openingTab = ({ tab, seenAt }: Choices, now: number): TabName =>
    wasLongAway(seenAt, now) ? "inbox" : tab;

/** The filters of this many projects are kept, the ones set last. */
export const MOST_PROJECTS = 100;

/** Not the bare id: an object lists number keys by size, and the order here is that of setting. */
export const projectKey = (project: number): string => `p${project}`;

export function withProjectFilter(
    filters: Choices["projectFilters"],
    project: number,
    filter: TaskFilter
): Choices["projectFilters"] {
    const id = projectKey(project);
    const others = Object.entries(filters).filter(([other]) => other !== id);
    const all: [string, TaskFilter][] = filter === "all" ? others : [...others, [id, filter]];
    return Object.fromEntries(all.slice(-MOST_PROJECTS));
}

type Read<T> = (value: unknown) => T | undefined;

const oneOf =
    <T extends string>(all: readonly T[]): Read<T> =>
    (value) =>
        all.includes(value as T) ? (value as T) : undefined;
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const CHAT_FILTERS = ["all", "unread", "direct", "groups", "projects"] as const;
const TASK_FILTERS = ["all", "mine", "Open", "WIP", "Blocked", "Pending", "Closed"] as const;
const taskFilter = oneOf<TaskFilter>(TASK_FILTERS);

/** How each choice is read from what was kept. Undefined: it means nothing. */
const READ: { [K in keyof Choices]: Read<Choices[K]> } = {
    tab: oneOf(TAB_NAMES),
    seenAt: (value) => (typeof value === "number" && value > 0 ? value : undefined),
    part: oneOf(PARTS),
    chatFilter: oneOf<ChatFilter>(CHAT_FILTERS),
    inboxFilter: oneOf<InboxFilter>(["all", "unread"]),
    myTasks: taskFilter,
    projectFilters: (value) =>
        isObject(value)
            ? Object.fromEntries(
                  Object.entries(value).flatMap(([id, one]) => {
                      const filter = taskFilter(one);
                      return filter ? [[id, filter]] : [];
                  })
              )
            : undefined,
    todoTag: (value) => (value === "all" || value === "none" || isId(value) ? value : undefined),
    todoOpen: (value) =>
        isObject(value)
            ? {
                  coming: value.coming === true,
                  done: value.done === true,
                  earlier: value.earlier === true,
              }
            : undefined,
    project: (value) => (isId(value) ? value : undefined),
    notes: (value) =>
        isObject(value) && isSection(value.section)
            ? { section: value.section, folder: isId(value.folder) ? value.folder : null }
            : undefined,
};

export function readChoices(text: string | null): Choices {
    let kept: unknown = null;
    try {
        kept = JSON.parse(text ?? "null");
    } catch {
        // Not ours to read: a new device's.
    }
    if (!isObject(kept)) return NEW_CHOICES;
    const read = <K extends keyof Choices>(key: K) => READ[key](kept[key]) ?? NEW_CHOICES[key];
    return Object.fromEntries(
        (Object.keys(NEW_CHOICES) as (keyof Choices)[]).map((key) => [key, read(key)])
    ) as unknown as Choices;
}

export interface ChoiceStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const MARK = "choices";

/** What the app kept before there was one mark for all. */
async function readOld(store: ChoiceStore): Promise<Choices> {
    const [part, project] = await Promise.all([
        store.mark("tasks.part"),
        store.mark("capture.project"),
    ]);
    return readChoices(JSON.stringify({ part, project: Number(project) }));
}

export function createChoices(onError: (error: unknown) => void = () => {}) {
    let value = NEW_CHOICES;
    let ready = false;
    let store: ChoiceStore | null = null;
    /** Goes up with every team that is opened or closed, so a late answer is dropped. */
    let turn = 0;
    const listeners = new Set<() => void>();
    const tell = () => listeners.forEach((listener) => listener());
    const forget = (isReady: boolean) => {
        turn += 1;
        store = null;
        value = NEW_CHOICES;
        ready = isReady;
        tell();
    };

    return {
        get: () => value,
        /** Whether what was kept is read, or nothing can be. */
        isReady: () => ready,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        async open(from: ChoiceStore): Promise<void> {
            const mine = ++turn;
            let kept = NEW_CHOICES;
            try {
                const text = await from.mark(MARK);
                kept = text === null ? await readOld(from) : readChoices(text);
            } catch (error) {
                onError(error);
            }
            if (mine !== turn) return;
            store = from;
            value = kept;
            ready = true;
            tell();
        },
        /** The device's data could not be opened: the app opens as a new one. */
        skip: () => forget(true),
        set(change: Partial<Choices>) {
            const keys = Object.keys(change) as (keyof Choices)[];
            if (keys.every((key) => change[key] === value[key])) return;
            value = { ...value, ...change };
            tell();
            store?.setMark(MARK, JSON.stringify(value)).catch(onError);
        },
        /** The team is left, or the person signed out: nothing of it stays in memory. */
        close: () => forget(false),
    };
}
