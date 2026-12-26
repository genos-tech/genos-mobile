/** What stands in the list, in which order. */
import type { RowWords } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import {
    type Device,
    deviceFinds,
    type FinderState,
    type Found,
    foundKey,
    idOf,
    inScope,
    type Scope,
    taskFound,
} from "@shared/find";
import { type RecentItem, withNames } from "@shared/recent";
import { findChats, type Hit } from "@shared/search";

export type Heading =
    | "favorites"
    | "recent"
    | "chats"
    | "messages"
    | "more"
    | Exclude<Scope, "all">;

export type Row =
    | { key: string; heading: Heading | "projects" }
    | { key: string; chat: Chat }
    | { key: string; hit: Hit }
    /** `inChat`: the name of the chat that a thread is in. */
    | { key: string; found: Found; inChat?: string }
    | { key: string; showAll: Exclude<Scope, "all">; count: number }
    /** The place of the task that the question names by its id, while it has no task. */
    | { key: string; looking: string; state: "asking" | "none" | "failed" };

/** How many of each kind, when all kinds are listed. */
const FEW = { chats: 3, tasks: 5, notes: 5, todos: 3, messages: 5 };
/** Of one kind alone. Past that, another word finds it sooner than scrolling. */
const MANY = 50;
/** Chats by name, when only chats are searched. */
const NAMES = 4;
const LATELY = 15;

interface Chats {
    chats: Chat[];
    nameOf: (chat: Chat) => string;
}

/** Before anything is typed: the favorites, then what was opened lately. */
export function beforeTyping(
    scope: Scope,
    recent: RecentItem[],
    favorites: Found[],
    device: Device,
    { chats, nameOf }: Chats
): Row[] {
    const byId = new Map(chats.map((chat) => [chat.id, chat]));
    const rows = (items: Found[], prefix: string): Row[] =>
        items.flatMap((found): Row[] => {
            const key = `${prefix}:${foundKey(found)}`;
            if (found.kind !== "chat" && found.kind !== "thread") return [{ key, found }];
            const chat = byId.get(found.id);
            // One that was left or is gone.
            if (!chat) return [];
            return found.kind === "chat"
                ? [{ key, chat }]
                : [{ key, found, inChat: nameOf(chat) }];
        });
    const starred = rows(
        withNames(favorites, device).filter((found) => inScope(found, scope)),
        "favorite"
    );
    const known = new Set(starred.map((row) => row.key.replace(/^favorite:/, "")));
    const lately = rows(
        withNames(recent, device).filter(
            (found) => inScope(found, scope) && !known.has(foundKey(found))
        ),
        "recent"
    ).slice(0, LATELY);
    return [
        ...(starred.length ? [{ key: "favorites", heading: "favorites" as const }] : []),
        ...starred,
        ...(lately.length ? [{ key: "recent", heading: "recent" as const }] : []),
        ...lately,
    ];
}

/**
 * What fits the words. The device's finds keep their places; what only the server has comes after
 * them, once the messages have answered, so that nothing moves under the finger.
 */
export function whileTyping({
    scope,
    query,
    server,
    hits,
    messagesAsked,
    device,
    chats,
    chatWords,
    userId,
    allChats,
}: {
    scope: Scope;
    query: string;
    server: FinderState;
    hits: Hit[];
    /** Whether the server still owes the messages. */
    messagesAsked: boolean;
    device: Device;
    chats: Chat[];
    chatWords: RowWords;
    userId: string;
    /** "Show all" was tapped on the chats. */
    allChats: boolean;
}): Row[] {
    const rows: Row[] = [];
    /** What is listed already, so that the server's finds do not say it twice. */
    const listed = new Set<string>();
    const all = scope === "all";
    const found = (items: Found[]): Row[] =>
        items.flatMap((item): Row[] => {
            const key = foundKey(item);
            if (listed.has(key)) return [];
            listed.add(key);
            return [{ key, found: item }];
        });

    // A task asked for by its id stands first, in a place that is kept for it.
    const id = scope === "all" || scope === "tasks" ? idOf(query) : null;
    if (id) {
        const here = device.tasks.find((task) => task.displayId.toUpperCase() === id.id);
        const { named } = server;
        if (here) rows.push(...found([taskFound(here)]));
        else if (id.written && named !== null) {
            if (typeof named === "string") {
                rows.push({ key: "named", looking: id.id, state: named });
            } else rows.push(...found([named]));
        }
    }

    /**
     * One kind. Its name is said among other kinds only: alone, the chip says it. `total`: how
     * many there are, when not all of them are among the few that are shown here.
     */
    const section = (
        kind: keyof typeof FEW & Exclude<Scope, "all">,
        heading: Heading | "projects",
        items: Row[],
        total: number
    ) => {
        if (all && items.length) rows.push({ key: `heading:${heading}`, heading });
        rows.push(...items);
        if (all && total > FEW[kind])
            rows.push({ key: `all:${kind}`, showAll: kind, count: total });
    };
    const most = (kind: "tasks" | "notes" | "todos") => (all ? FEW[kind] : MANY);

    if (scope === "all" || scope === "chats") {
        const named = findChats(chats, query, userId, chatWords).map(
            (chat): Row => ({ key: `chat:${chat.id}`, chat })
        );
        if (all) section("chats", "chats", named.slice(0, FEW.chats), named.length);
        else if (named.length) {
            const shown = allChats ? named : named.slice(0, NAMES);
            rows.push({ key: "heading:chats", heading: "chats" }, ...shown);
            if (shown.length < named.length) {
                rows.push({ key: "all:chats", showAll: "chats", count: named.length });
            }
        }
    }

    const here = deviceFinds(query, device);
    if (scope === "all" || scope === "tasks") {
        // Only what is shown counts as listed: the server may rank a hidden one high.
        const projects = found(here.projects.slice(0, all ? 2 : MANY));
        if (all && projects.length) rows.push({ key: "heading:projects", heading: "projects" });
        rows.push(...projects);
        const tasks = here.tasks.filter((task) => !listed.has(foundKey(task)));
        section("tasks", "tasks", found(tasks.slice(0, most("tasks"))), tasks.length);
    }
    for (const kind of ["notes", "todos"] as const) {
        if (scope !== "all" && scope !== kind) continue;
        section(kind, kind, found(here[kind].slice(0, most(kind))), here[kind].length);
    }

    if ((scope === "all" || scope === "chats") && hits.length) {
        rows.push({ key: "heading:messages", heading: "messages" });
        const shown = all ? hits.slice(0, FEW.messages) : hits;
        rows.push(...shown.map((hit) => ({ key: hit.key, hit })));
        if (all && hits.length > FEW.messages) {
            rows.push({ key: "all:messages", showAll: "chats", count: 0 });
        }
    }

    // After the messages, which can still come in above: not before they are there.
    if (!(all && messagesAsked)) {
        const loose = server.named && typeof server.named !== "string" ? [server.named] : [];
        const more = found(
            [...loose, ...server.items].map((item) => {
                if (item.kind !== "task") return item;
                const known = device.tasks.find((task) => task.id === item.id);
                return known ? { ...taskFound(known), line: item.line } : item;
            }) as Found[]
        );
        if (more.length && all) rows.push({ key: "heading:more", heading: "more" });
        rows.push(...more);
    }
    return rows;
}
