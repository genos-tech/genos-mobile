/** What the to-do list asks of the server, and how its answers are read. */
import type { ApiError, PatchApi } from "./api";
import { type ViaApp, viaApp } from "./via-app";

/** As many letters as the server takes in a title. */
export const TODO_TITLE_LENGTH = 512;

export interface Todo {
    /** The server's id, or one of our own until the server has it. */
    id: string;
    /** The day it is for, such as "2026-03-04". */
    day: string;
    title: string;
    /** Blocks of the web app's editor, or null. */
    notes: unknown[] | null;
    done: boolean;
    /** When it was ticked, in milliseconds. */
    doneAt: number | null;
    /** The to-do that this one is a part of. */
    parentId: string | null;
    tagId: number | null;
    order: number;
    /** The AI app that wrote it last, when it has a mark of its own. Null: the person themselves. */
    app: ViaApp | null;
}

export interface TodoTag {
    id: number;
    name: string;
    /** The person's own color for it, such as "#3b82f6". */
    color: string;
}

/** What a person changes of a to-do: only the fields that are there. */
export type TodoFields = Partial<Pick<Todo, "title" | "notes" | "done" | "day" | "tagId">>;

/** A to-do that comes again. It is made and changed on the web. */
export interface TodoRepeat {
    id: number;
    title: string;
    tagId: number | null;
    /** As in a calendar, such as "RRULE:FREQ=DAILY". */
    rule: string;
    start: string;
    /** The last day whose to-do was made. */
    made: string | null;
}

/** Everything of the list, as the server gave it. */
export interface TodoList {
    repeats: TodoRepeat[];
    items: Todo[];
    tags: TodoTag[];
    /** By to-do, in milliseconds. */
    reminders: Record<string, number>;
}

/** Whole days that come with what is done in them: one more than today, for another time zone. */
const DONE_DAYS = "2";
const COLOR = /^#[0-9a-f]{6}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const record = (value: unknown) => (value ?? {}) as Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const listOf = (value: unknown): unknown[] => {
    if (!Array.isArray(value)) throw new Error("not a list");
    return value;
};
const idOf = (value: unknown) =>
    typeof value === "number" || (typeof value === "string" && value) ? String(value) : null;
const timeOf = (value: unknown) => Date.parse(text(value)) || null;

export function readTodo(value: unknown, day: string): Todo | null {
    const from = record(value);
    const id = idOf(from.itemId);
    if (!id) return null;
    const done = from.isCompleted === true;
    return {
        id,
        day,
        title: text(from.title),
        notes: Array.isArray(from.notes) && from.notes.length ? (from.notes as unknown[]) : null,
        done,
        doneAt: done ? timeOf(from.tsCompletedAt) : null,
        parentId: idOf(from.parentItemId),
        tagId: typeof from.categoryId === "number" ? from.categoryId : null,
        order: Number(from.sortOrder) || 0,
        app: viaApp(from.via) ?? null,
    };
}

function readGroups(value: unknown): Todo[] {
    return listOf(record(value).groups).flatMap((group) => {
        const { localDate, items } = record(group);
        if (!DAY.test(text(localDate)) || !Array.isArray(items)) return [];
        return items.map((item) => readTodo(item, text(localDate))).filter((one) => one !== null);
    });
}

function readTags(value: unknown): TodoTag[] {
    return listOf(value).flatMap((one) => {
        const { categoryId, name, color } = record(one);
        if (typeof categoryId !== "number") return [];
        return {
            id: categoryId,
            name: text(name),
            color: COLOR.test(text(color)) ? text(color) : "",
        };
    });
}

function readReminders(value: unknown): Record<string, number> {
    return Object.fromEntries(
        listOf(record(value).reminders).flatMap((one) => {
            const { itemId, remindAt } = record(one);
            const [id, at] = [idOf(itemId), timeOf(remindAt)];
            return id && at ? [[id, at]] : [];
        })
    );
}

function readRepeat(value: unknown): TodoRepeat | null {
    const from = record(value);
    if (typeof from.scheduleId !== "number" || from.isActive !== true) return null;
    return {
        id: from.scheduleId,
        title: text(from.title),
        tagId: typeof from.categoryId === "number" ? from.categoryId : null,
        rule: text(from.rrule),
        start: text(from.startDate),
        made: text(from.lastMaterializedDate) || null,
    };
}

export function createTodoServer(api: PatchApi, teamId: string) {
    const path = (id: string, rest = "") => `/api/v2/todo/items/${encodeURIComponent(id)}/${rest}`;
    return {
        teamId,

        /** With `day`, also everything of that day, however long ago it was done. */
        async list(day: string | null = null): Promise<Omit<TodoList, "repeats">> {
            const team = { team_id: teamId };
            // First by itself: at the start of the app much else is asked for at the same time.
            // And so the tag of a new one is always there too.
            const groups = await api.get("/api/v2/todo/groups/", {
                ...team,
                done_days: DONE_DAYS,
                ...(day && { whole_days: day }),
            });
            const [tags, reminders] = await Promise.all([
                api.get("/api/v2/todo/categories/", team),
                api.get("/api/v2/todo/reminders/"),
            ]);
            return {
                items: readGroups(groups),
                tags: readTags(tags),
                reminders: readReminders(reminders),
            };
        },

        /** The day that it is on now. Null: it is gone, or not this person's. */
        async dayOf(id: string): Promise<string | null> {
            try {
                const day = text(record(await api.get<unknown>(path(id))).localDate);
                return DAY.test(day) ? day : null;
            } catch (error) {
                const { kind, fromApi } = error as Partial<ApiError>;
                if (fromApi && (kind === "not-found" || kind === "forbidden")) return null;
                throw error;
            }
        },

        /** Those that come again and are not paused. */
        async repeats(): Promise<TodoRepeat[]> {
            const answer = await api.get<unknown>("/api/v2/todo/schedules/", { team_id: teamId });
            return listOf(answer).flatMap((one) => readRepeat(one) ?? []);
        },

        /**
         * Makes the to-do of a repeating one for this day. The server does it once for a day,
         * whoever asks. Null: another device was first, and `list` has it.
         */
        async makeRepeat(id: number, day: string): Promise<Todo | null> {
            const answer = await api.post<unknown>(`/api/v2/todo/schedules/${id}/claim/`, {
                date: day,
                create_item: true,
            });
            return readTodo(record(answer).item, day);
        },

        /** `key` is our own id: the server keeps one to-do for one key, so asking again is safe. */
        async create(key: string, todo: Todo): Promise<Todo> {
            const answer = await api.post<unknown>("/api/v2/todo/items/", {
                correlation_id: key,
                team_id: teamId,
                local_date: todo.day,
                title: todo.title,
                notes: todo.notes,
                category_id: todo.parentId === null ? todo.tagId : null,
                parent_item_id: todo.parentId === null ? null : Number(todo.parentId),
                sort_order: todo.order,
            });
            const made = readTodo(answer, todo.day);
            if (!made) throw new Error("not a to-do");
            return made;
        },

        /** Sets values, so it is safe to repeat. `day` is the one it is on when that stays. */
        async change(id: string, fields: TodoFields, day: string): Promise<Todo> {
            const { title, notes, done, tagId } = fields;
            const answer = await api.patch<unknown>(path(id), {
                ...(title !== undefined && { title }),
                ...(notes !== undefined && { notes }),
                ...(done !== undefined && { is_completed: done }),
                ...(tagId !== undefined && { category_id: tagId }),
                ...(fields.day !== undefined && { local_date: fields.day }),
            });
            const changed = readTodo(answer, fields.day ?? day);
            if (!changed) throw new Error("not a to-do");
            return changed;
        },

        remove: (id: string) => api.delete(path(id)),

        /** A new reminder takes the place of the one before. */
        remind: (id: string, at: number) =>
            api.post<unknown>(path(id, "reminder/"), { remindAt: new Date(at).toISOString() }),

        cancelReminder: (id: string) => api.delete(path(id, "reminder/")),
    };
}

export type TodoServer = ReturnType<typeof createTodoServer>;
