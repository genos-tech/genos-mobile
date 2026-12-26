/**
 * What was opened lately on this phone, as the web keeps it in its browser. Only what it is and its
 * ids: the names are read from what the device keeps when they are shown.
 */
import { type Device, foundKey, type Found, taskFound } from "./find";
import { isNoteKind } from "./links";
import { keyOf as noteKey } from "./notes";

export type RecentItem = Extract<Found, { kind: "chat" | "thread" }> | Opened;
type Opened =
    | { kind: "task"; id: string }
    | { kind: "note"; id: string; noteKind: "personal" | "task" | "chat" }
    | { kind: "project"; id: string };

export const MOST_RECENT = 30;
const MARK = "recent";

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** What a screen of the tabs opened, by the name of its route. Null: it is not kept. */
export function recentOfRoute(route: string, params: unknown): RecentItem | null {
    const { id, root, kind } = (params ?? {}) as Record<string, unknown>;
    if (!text(id)) return null;
    switch (route) {
        case "chat/[id]":
            return { kind: "chat", id: text(id) };
        case "chat/[id]/thread/[root]":
            return text(root) ? { kind: "thread", id: text(id), rootId: text(root) } : null;
        case "task/[id]":
            return { kind: "task", id: text(id) };
        case "note/[id]":
            return isNoteKind(kind) ? { kind: "note", id: text(id), noteKind: kind } : null;
        case "project/[id]":
            return { kind: "project", id: text(id) };
        default:
            return null;
    }
}

export interface RecentStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const keyOf = (item: RecentItem) => foundKey(item as Found);

/**
 * The names of what was opened lately and of the favorites, as the device has them now. What has
 * none there is left out: nothing is listed that cannot be told apart. A chat keeps only its id,
 * for the list of chats to name.
 */
export function withNames(
    items: (RecentItem | Found)[],
    { tasks, projects, notes }: Pick<Device, "tasks" | "projects" | "notes">
): Found[] {
    const task = new Map(tasks.map((row) => [row.id, row]));
    const project = new Map(projects.map((one) => [String(one.id), one.name]));
    const note = new Map(
        [...(notes?.notes ?? []), ...(notes?.recent ?? [])].map((row) => [noteKey(row), row])
    );
    return items.flatMap((item): Found[] => {
        switch (item.kind) {
            case "chat":
            case "thread":
            case "todo":
            case "folder":
                return [item as Found];
            case "task": {
                const row = task.get(item.id);
                if (row) return [taskFound(row)];
                return "title" in item && item.title ? [item] : [];
            }
            case "note": {
                const row = note.get(noteKey({ kind: item.noteKind, id: item.id }));
                if (row) {
                    const { title, place } = row;
                    return [{ kind: "note", id: item.id, noteKind: item.noteKind, title, place }];
                }
                return "title" in item ? [item] : [];
            }
            case "project": {
                const title = project.get(item.id);
                return title ? [{ kind: "project", id: item.id, title }] : [];
            }
        }
    });
}

export function createRecent({
    store,
    onError = () => {},
}: {
    store: RecentStore;
    onError?: (error: unknown) => void;
}) {
    let items: RecentItem[] = [];
    let opening: Promise<void> | null = null;
    const listeners = new Set<() => void>();
    const set = (next: RecentItem[]) => {
        items = next.slice(0, MOST_RECENT);
        listeners.forEach((listener) => listener());
    };

    /** The device's list, once. What was opened meanwhile stays in front of it. */
    const open = () =>
        (opening ??= store
            .mark(MARK)
            .then((kept) => {
                const list = kept ? (JSON.parse(kept) as RecentItem[]) : [];
                const known = new Set(items.map(keyOf));
                set([...items, ...list.filter((item) => !known.has(keyOf(item)))]);
            })
            .catch(onError));

    return {
        get: () => items,
        open,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        async add(item: RecentItem) {
            await open();
            const key = keyOf(item);
            if (items[0] && keyOf(items[0]) === key) return;
            set([item, ...items.filter((one) => keyOf(one) !== key)]);
            await store.setMark(MARK, JSON.stringify(items)).catch(onError);
        },
    };
}

export type Recent = ReturnType<typeof createRecent>;
