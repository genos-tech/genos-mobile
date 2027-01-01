/** The person's own tags on group chats, as the web app sets them. The device keeps what was last
 * read, so they stand beside the names without a connection too. */
import type { Api } from "./api";
import type { Tag } from "./task-server";

export interface GroupTagsStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** By chat id. A chat with no tag is not in it. */
export type GroupTags = Record<string, Tag[]>;

export const GROUP_TAGS_KEY = "group-tags";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object";

/** The answer of `GET /api/v3/personal-tags/`. */
export function readGroupTags(answer: unknown): GroupTags {
    const all = isRow(answer) ? answer : {};
    const tags = new Map<unknown, Tag>();
    for (const row of Array.isArray(all.tags) ? all.tags : []) {
        if (!isRow(row) || typeof row.name !== "string" || !row.name) continue;
        tags.set(row.tagId, {
            name: row.name,
            color: typeof row.color === "string" ? row.color : "",
            textColor: typeof row.textColor === "string" ? row.textColor : "",
        });
    }
    const found: GroupTags = {};
    for (const [chatId, ids] of Object.entries(isRow(all.assignments) ? all.assignments : {})) {
        const own = (Array.isArray(ids) ? ids : []).flatMap((id) => tags.get(id) ?? []);
        if (own.length) found[chatId] = own;
    }
    return found;
}

export type GroupTagStore = ReturnType<typeof createGroupTags>;

export function createGroupTags(options: {
    store: GroupTagsStore;
    /** Null in a build with no servers. */
    api: Api | null;
}) {
    const { store, api } = options;
    const listeners = new Set<() => void>();
    let state: GroupTags = {};
    let kept = "";
    const show = (value: string) => {
        if (value === kept) return;
        kept = value;
        state = JSON.parse(value) as GroupTags;
        listeners.forEach((tell) => tell());
    };
    return {
        get: () => state,
        subscribe(tell: () => void) {
            listeners.add(tell);
            return () => void listeners.delete(tell);
        },
        async open() {
            const value = await store.mark(GROUP_TAGS_KEY);
            if (value) show(value);
        },
        /** A server that does not answer leaves what is kept. */
        async refresh() {
            if (!api) return;
            let value: string;
            try {
                value = JSON.stringify(readGroupTags(await api.get("/api/v3/personal-tags/")));
            } catch {
                return;
            }
            await store.setMark(GROUP_TAGS_KEY, value);
            show(value);
        },
    };
}
