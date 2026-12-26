/** How the to-dos are put in order, filtered and read on the screens. No words of its own. */
import type { ShownTodo } from "./todos";

/** All of them, those without a tag, or those with this one. */
export type TagFilter = "all" | "none" | number;

/** A to-do with its parts under it. */
export interface TodoEntry {
    todo: ShownTodo;
    parts: ShownTodo[];
}

export interface TodoGroups {
    today: TodoEntry[];
    /** Not done on their day, the newest day first. */
    earlier: TodoEntry[];
    /** For another day, the next one first. */
    coming: TodoEntry[];
    /** Ticked today, whatever day they are for, the last one first. */
    done: TodoEntry[];
}

const byOrder = (a: ShownTodo, b: ShownTodo) =>
    a.order - b.order ||
    // One that the server does not have yet is the newest.
    (Number(a.id) || Infinity) - (Number(b.id) || Infinity) ||
    0;

const sorted = (entries: TodoEntry[], compare: (a: ShownTodo, b: ShownTodo) => number) =>
    entries.sort((a, b) => compare(a.todo, b.todo) || byOrder(a.todo, b.todo) || 0);

/**
 * `today` is the person's own day and `isToday` says whether a moment is in it. `stays`: the keys
 * of those that were ticked just now, which keep their place for a moment.
 */
export function arrange(
    todos: ShownTodo[],
    options: {
        today: string;
        isToday: (at: number) => boolean;
        tag?: TagFilter;
        stays?: ReadonlySet<string>;
    }
): TodoGroups {
    const { today, isToday, tag = "all", stays } = options;
    const byId = new Map(todos.map((todo) => [todo.id, todo]));
    const isOpen = (todo: ShownTodo) => !todo.done || !!stays?.has(todo.key);
    const parts = new Map<string, ShownTodo[]>();
    const tops: ShownTodo[] = [];
    for (const todo of todos) {
        const parent = todo.parentId === null ? undefined : byId.get(todo.parentId);
        // An open part of something that is done would be hidden with it, so it stands alone.
        if (!parent || (isOpen(todo) && !isOpen(parent))) tops.push(todo);
        else parts.set(parent.id, [...(parts.get(parent.id) ?? []), todo]);
    }
    const groups: TodoGroups = { today: [], earlier: [], coming: [], done: [] };
    for (const todo of tops) {
        if (tag !== "all" && todo.tagId !== (tag === "none" ? null : tag)) continue;
        const entry = { todo, parts: (parts.get(todo.id) ?? []).sort(byOrder) };
        if (!isOpen(todo)) {
            if (todo.doneAt !== null && isToday(todo.doneAt)) groups.done.push(entry);
        } else if (todo.day === today) groups.today.push(entry);
        else groups[todo.day < today ? "earlier" : "coming"].push(entry);
    }
    sorted(groups.today, () => 0);
    sorted(groups.earlier, (a, b) => b.day.localeCompare(a.day));
    sorted(groups.coming, (a, b) => a.day.localeCompare(b.day));
    sorted(groups.done, (a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
    return groups;
}

export const openCount = (entries: TodoEntry[]): number =>
    entries.filter(({ todo }) => !todo.done).length;

/** The words of a title, some of which lead somewhere. */
export interface TitlePart {
    text: string;
    href?: string;
}

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s]+)/g;
/** What follows an address in a sentence and is not a part of it. */
const AFTER = /[.,;:!?)\]}'"。、）」]+$/;

/** Reads a title as the web app does: `[words](address)`, and an address by itself. */
export function titleParts(title: string): TitlePart[] {
    const parts: TitlePart[] = [];
    let at = 0;
    const plain = (text: string) => text && parts.push({ text });
    for (const match of title.matchAll(LINK)) {
        const [whole, words, address, bare] = match;
        plain(title.slice(at, match.index));
        at = match.index + whole.length;
        if (bare) {
            const href = bare.replace(AFTER, "");
            parts.push({ text: href, href });
            plain(bare.slice(href.length));
        } else if (/^https?:\/\//i.test(address!)) parts.push({ text: words!, href: address! });
        else plain(whole);
    }
    plain(title.slice(at));
    return parts;
}

/** The title as it is read out: without the addresses that stand behind words. */
export const titleText = (title: string): string =>
    titleParts(title)
        .map(({ text }) => text)
        .join("");
