/**
 * Search in the chats. The device is asked first, which also works without a connection; what only
 * the server knows comes after it, one result for each message. With a server that cannot search
 * inside one chat, older messages of it can be fetched and searched here.
 */
import { type Api, ApiError } from "./api";
import { type Block, bodyOf, type Inline, readBody, type RefWords } from "./body";
import { chatName, type RowWords } from "./chat-row";
import type { Chat } from "./chats";
import { bodyMarks } from "./marks";
import type { Message } from "./messages";
import { fetchOlder, type OlderStore } from "./older";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** Typing pauses this long before the device is read, and before the server is asked. */
const DEVICE_MS = 120;
const SERVER_MS = 400;
/** The most messages that are shown. Whoever needs more types another word. */
export const MOST_HITS = 60;
/**
 * As many as are shown: the server's newest ones are mostly those the device has, and what is
 * older only shows when the answer goes back further than that.
 */
const FROM_SERVER = MOST_HITS;
/** Read at once from the device, so a common word does not hold up everything else. */
const BATCH = 200;
/** Pages of older messages that one press asks for, when they have nothing that fits. */
const PAGES = 4;
/** What stands before the found word in a line, and the length of the line. */
const LEAD = 28;
const LINE = 180;

/** The same letters in another width or case are the same letters. */
export const plain = (value: string): string => value.normalize("NFKC").toLocaleLowerCase();

export const wordsOf = (query: string): string[] => [
    ...new Set(plain(query).split(/\s+/).filter(Boolean)),
];

/** One letter with the marks that belong to it, such as a voiced sound of Japanese. */
const LETTER = /[^][\u0300-\u036f\u3099\u309a\uff9e\uff9f]*/gu;

export interface Part {
    text: string;
    /** One of the words that were searched for. */
    found: boolean;
}

/** Where the words are in a text, or null when one of them is not. */
function placesOf(text: string, words: string[]): [number, number][] | null {
    let folded = "";
    /** For each place in `folded`, the letter of `text` it comes from: its start and its end. */
    const from: [number, number][] = [];
    for (const { 0: letter, index } of text.matchAll(LETTER)) {
        const same = plain(letter);
        for (let i = 0; i < same.length; i += 1) from.push([index, index + letter.length]);
        folded += same;
    }
    const places: [number, number][] = [];
    for (const word of words) {
        let at = folded.indexOf(word);
        if (at < 0) return null;
        for (; at >= 0; at = folded.indexOf(word, at + word.length)) {
            places.push([from[at]![0], from[at + word.length - 1]![1]]);
        }
    }
    return places.sort((a, b) => a[0] - b[0]);
}

/** Whether every word is in the text. */
export const fits = (text: string, words: string[]): boolean => placesOf(text, words) !== null;

/** A picture emoji's code. It has a letter, so a time of day is none. */
const CODE = /:(?=[0-9_+-]*[a-z])[a-z0-9_+-]{1,50}:/g;

/** One line of the text around the first word, in parts, or null when a word is not in it. */
export function excerpt(source: string, words: string[]): Part[] | null {
    const text = source.replace(/\s+/g, " ").trim();
    const found = placesOf(text, words);
    if (!found) return null;
    // A code is drawn as one picture, so it is found, shown or left out as a whole.
    const codes = [...text.matchAll(CODE)].map((code): [number, number] => [
        code.index,
        code.index + code[0].length,
    ]);
    const around = (at: number) => codes.find(([from, to]) => from < at && at < to);
    const places = found.map(([from, to]): [number, number] => [
        around(from)?.[0] ?? from,
        around(to)?.[1] ?? to,
    ]);
    const first = places[0]?.[0] ?? 0;
    let start = 0;
    if (first > LEAD * 1.5) {
        start = first - LEAD;
        // Not in the middle of a word, where the language has spaces.
        const space = text.indexOf(" ", start);
        if (space >= 0 && space < first) start = space + 1;
        // Never between the two halves of one character.
        else if (/[\udc00-\udfff]/.test(text[start]!)) start += 1;
        start = around(start)?.[0] ?? start;
    }
    let end = Math.min(text.length, start + LINE);
    if (/[\udc00-\udfff]/.test(text[end] ?? "")) end -= 1;
    end = around(end)?.[1] ?? end;
    const parts: Part[] = [];
    let done = start;
    const add = (to: number, found: boolean) => {
        if (to > done) parts.push({ text: text.slice(done, to), found });
        done = Math.max(done, to);
    };
    for (const [from, to] of places) {
        if (from >= end) break;
        add(from, false);
        add(Math.min(to, end), true);
    }
    add(end, false);
    if (start > 0) parts.unshift({ text: "… ", found: false });
    if (end < text.length) parts.push({ text: " …", found: false });
    return parts;
}

/** All words a person can read in a message, with the names of its files. */
export function searchText(message: Message, refs: RefWords): string {
    const line = (content: Inline[]) => content.map((run) => run.text).join("");
    const of = (block: Block): string => {
        switch (block.kind) {
            case "text":
                return line(block.content);
            case "code":
                return block.code;
            case "table":
                return block.rows.map((row) => row.map(line).join(" ")).join("\n");
            case "media":
                return `${block.name} ${block.caption}`;
            case "divider":
                return "";
        }
    };
    const text = readBody(bodyOf(message), refs).map(of).join("\n").trim();
    // A task card has its title in the stored line only.
    return text || (typeof message.bodyText === "string" ? message.bodyText : "");
}

export interface Hit {
    key: string;
    channelId: string;
    /** What the server calls the chat, when the message came from there. */
    title: string | null;
    /** Null when it is only known that the thread has the words. */
    messageId: string | null;
    /** The message a thread is about, for a reply. */
    rootId: string | null;
    /** The task whose comment it is. */
    taskId: string | null;
    /** Null when it is not known. */
    sender: { userId: string; name: string } | null;
    parts: Part[];
    /** The real mentions and links in `parts`, of a message that is on the device. */
    marks?: string[];
    /** 0 when it is not known. */
    at: number;
}

export interface SearchStore extends OlderStore {
    byIds(ids: string[]): Promise<Message[]>;
    /**
     * Messages that may have all the words of `wordsOf`, newest first. Without a chat: those of
     * every chat in the list.
     */
    find(
        words: string[],
        options: { channelId?: string; before: Message | null; limit: number }
    ): Promise<Message[]>;
}

export interface SearchState {
    /** What was asked, or "" for nothing. */
    query: string;
    /** Those of the device, newest first, then what only the server found. */
    hits: Hit[];
    /** The device was read for this question. Until then the hits are those of the last one. */
    read: boolean;
    /** The device could not be read, so nothing is known about what it has. */
    broken: boolean;
    /**
     * "none": this build has no server. "partly": it is still learning the team's messages.
     * "short": it could not look everywhere in time.
     */
    server: "asking" | "done" | "partly" | "short" | "offline" | "failed" | "none";
    /** The server has more messages that fit than it gave. */
    more: boolean;
    /** In one chat: whether there are messages that are not on the device. */
    older: "more" | "loading" | "failed" | "end";
    /** In one chat: how far back the device has it. */
    back: number | null;
}

export interface SearchOptions {
    store: SearchStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    /** Only this chat. */
    channelId?: string;
    refs: RefWords;
    /** The people this person blocked, also without a network. */
    blocked?: () => ReadonlySet<string>;
    onError?: (error: unknown) => void;
}

const IDLE: SearchState = {
    query: "",
    hits: [],
    read: false,
    broken: false,
    server: "none",
    more: false,
    older: "end",
    back: null,
};

type Row = Record<string, unknown>;
const text = (value: unknown): string | null =>
    typeof value === "string" && value ? value : null;

export function createSearch(options: SearchOptions) {
    const { store, api, teamId, channelId, refs, onError = () => {} } = options;
    const { blocked = () => new Set<string>() } = options;
    let state = IDLE;
    const listeners = new Set<() => void>();
    /** Changes with every question, so an answer to an older one is left alone. */
    let turn = 0;
    let timers: number[] = [];
    let here: Hit[] = [];
    let there: Hit[] = [];
    /** The server searched all of the chat for this question: nothing to fetch and search here. */
    let searchedAll = false;

    function publish(change: Partial<SearchState>) {
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }

    /** What the device has comes first; the server adds only what is not there yet. */
    function together(): Hit[] {
        const known = new Set(here.flatMap((hit) => [hit.messageId, hit.rootId]));
        const more = there.filter((hit) =>
            hit.messageId ? !here.some((one) => one.key === hit.key) : !known.has(hit.rootId)
        );
        return [...here, ...more].slice(0, MOST_HITS);
    }

    /** `some`: not every word has to be there, as the server also knows other forms of a word. */
    function hitOf(message: Message, words: string[], some: boolean, roots: Map<string, Message>) {
        const { systemNotice } = (message.metadata ?? {}) as Row;
        // Genos wrote it in English, and each reader sees it in their own language.
        if (systemNotice != null || message.deletedAt) return null;
        // Written by someone this person has blocked.
        const writer = (message.sender as Row | null | undefined)?.userId;
        if (message.fromBlocked === true || blocked().has(writer as string)) return null;
        const all = searchText(message, refs);
        const parts = some ? someOf(all, words) : excerpt(all, words);
        if (!parts) return null;
        const rootId = message.isThreadReply ? text(message.threadRootId) : null;
        const task = (rootId && roots.get(rootId)?.taskId) ?? null;
        const { userId, userName } = (message.sender ?? {}) as Row;
        const hit: Hit = {
            key: message.id,
            channelId: message.channelId,
            title: null,
            messageId: message.id,
            rootId,
            taskId: task == null || task === "" ? null : String(task),
            sender: text(userId) ? { userId: text(userId)!, name: text(userName) ?? "" } : null,
            parts,
            marks: bodyMarks(bodyOf(message), refs),
            at: Date.parse(message.tsSent) || 0,
        };
        return hit;
    }

    async function hitsOf(messages: Message[], words: string[], some = false): Promise<Hit[]> {
        const ids = messages.flatMap((m) => (m.isThreadReply && text(m.threadRootId)) || []);
        const found = ids.length ? await store.byIds([...new Set(ids)]) : [];
        const roots = new Map(found.map((root) => [root.id, root]));
        return messages.flatMap((message) => hitOf(message, words, some, roots) ?? []);
    }

    /** The store finds too much, such as words of an address. Null when no longer wanted. */
    async function readDevice(words: string[], mine: number): Promise<Hit[] | null> {
        const hits: Hit[] = [];
        let before: Message | null = null;
        for (;;) {
            const rows = await store.find(words, { channelId, before, limit: BATCH });
            if (mine !== turn) return null;
            hits.push(...(await hitsOf(rows, words)));
            if (mine !== turn) return null;
            if (rows.length < BATCH || hits.length >= MOST_HITS) return hits.slice(0, MOST_HITS);
            before = rows.at(-1)!;
        }
    }

    async function whatIsOlder(): Promise<Pick<SearchState, "older" | "back">> {
        if (!channelId || searchedAll) return { older: "end", back: null };
        const { id, end } = await store.oldest(channelId);
        const [oldest] = id ? await store.byIds([id]) : [];
        return {
            older: end || !id || !api ? "end" : "more",
            back: (oldest && Date.parse(oldest.tsSent)) || null,
        };
    }

    async function askDevice(words: string[], mine: number) {
        try {
            const found = await readDevice(words, mine);
            if (!found) return;
            const older = await whatIsOlder();
            if (mine !== turn) return;
            here = found;
            publish({
                hits: together(),
                read: true,
                broken: false,
                ...(searchedAll ? { older: "end" as const, back: null } : older),
            });
        } catch (error) {
            onError(error);
            if (mine !== turn) return;
            here = [];
            const older = { older: "end", back: null } as const;
            publish({ hits: together(), read: true, broken: true, ...older });
        }
    }

    async function askServer(from: Api, words: string[], mine: number) {
        try {
            const answer = await from.post<Row>("/api/v2/search/", {
                query: state.query,
                team_id: teamId,
                entity_types: ["chat"],
                limit: FROM_SERVER,
                // One result for each message, and inside one chat only that chat's. A server that
                // does not know these answers one row per chat and thread, by the fields below.
                per_message: true,
                ...(channelId && { chat_id: channelId }),
                // Words only: it is quick, and no AI is asked for it.
                use_vector: false,
                min_score_ratio: 0.5,
                min_score: 0.01,
            });
            if (!Array.isArray(answer?.results)) throw new ApiError("server");
            const rows = (answer.results as Row[]).filter(
                (row) =>
                    text(row?.chat_id) &&
                    (!channelId || row.chat_id === channelId) &&
                    // Someone this person has blocked.
                    row.fromBlocked !== true
            );
            const perMessage = answer.per_message === true;
            const ids = rows.flatMap((row) => text(row.message_id) ?? []);
            // Also the messages that replies belong to: a task's comment leads to the task.
            const roots = rows.flatMap((row) => (perMessage && replyRoot(row)) || []);
            const found = await store.byIds([...new Set([...ids, ...roots])]);
            const kept = new Map(found.map((message) => [message.id, message]));
            const hits: Hit[] = [];
            for (const row of rows) {
                const terms = Array.isArray(row.matched_terms) ? row.matched_terms : [];
                const all = [...words, ...terms.flatMap((term) => wordsOf(text(term) ?? ""))];
                const stored = kept.get(text(row.message_id) ?? "");
                // The device knows its newest words, and whether it was deleted.
                if (stored) hits.push(...(await hitsOf([stored], all, true)));
                else if (!perMessage) hits.push(serverHit(row, all));
                else hits.push(messageHit(row, all, kept.get(replyRoot(row) ?? "")));
            }
            if (mine !== turn) return;
            there = hits;
            searchedAll ||= perMessage;
            publish({
                more: perMessage && answer.has_more === true,
                ...(perMessage && { older: "end" as const, back: null }),
                server:
                    answer.degraded === true
                        ? "short"
                        : answer.indexing === true
                          ? "partly"
                          : "done",
                // Else with those of the device, which come first.
                ...(state.read && { hits: together() }),
            });
        } catch (error) {
            const offline = error instanceof ApiError && error.kind === "offline";
            if (!offline) onError(error);
            if (mine === turn) publish({ server: offline ? "offline" : "failed" });
        }
    }

    function start(query: string) {
        stop();
        const mine = (turn += 1);
        const words = wordsOf(query);
        there = [];
        searchedAll = false;
        // What was found before stays until there is something to put in its place.
        const server = api ? "asking" : "none";
        publish({ query, read: false, broken: false, more: false, server });
        timers = [setTimeout(() => void askDevice(words, mine), DEVICE_MS)];
        if (api) timers.push(setTimeout(() => void askServer(api, words, mine), SERVER_MS));
    }

    function stop() {
        timers.forEach(clearTimeout);
        timers = [];
    }

    return {
        get: (): SearchState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What the person has typed so far. */
        ask(typed: string) {
            const query = typed.trim();
            if (query === state.query) return;
            if (query) return start(query);
            stop();
            turn += 1;
            here = [];
            there = [];
            publish(IDLE);
        },

        /** The same question once more, such as with a connection again. */
        again() {
            if (state.query) start(state.query);
        },

        /** Fetches older messages of the chat until some of them fit, and shows those too. */
        async searchOlder() {
            if (!api || !channelId || !state.read || searchedAll) return;
            if (state.older !== "more" && state.older !== "failed") return;
            const mine = turn;
            const words = wordsOf(state.query);
            const before = here.length;
            publish({ older: "loading" });
            try {
                for (let page = 0; page < PAGES; page += 1) {
                    const more = await fetchOlder(api, store, channelId);
                    if (mine !== turn) return;
                    const found = await readDevice(words, mine);
                    if (!found) return;
                    here = found;
                    const next = await whatIsOlder();
                    if (mine !== turn) return;
                    const done = !more || next.older === "end" || here.length > before;
                    const last = done || page === PAGES - 1;
                    publish({ ...next, hits: together(), ...(!last && { older: "loading" }) });
                    if (last) return;
                }
            } catch (error) {
                onError(error);
                if (mine === turn) publish({ older: "failed" });
            }
        },

        close() {
            stop();
            turn += 1;
        },
    };
}

export type Search = ReturnType<typeof createSearch>;

/** A line in which the words that are there are marked. */
const someOf = (source: string, words: string[]): Part[] =>
    excerpt(
        source,
        words.filter((word) => fits(source, [word]))
    ) ?? [];

/** The message a reply belongs to, in a row of one message. */
const replyRoot = (row: Row): string | null =>
    row.is_thread_reply === true ? text(row.thread_id) : null;

/** A row for one message: who wrote it and when. `root`: what the device has of its thread. */
function messageHit(row: Row, words: string[], root: Message | undefined): Hit {
    const messageId = text(row.message_id);
    const rootId = replyRoot(row);
    const userId = text(row.sender_id);
    const task = root?.taskId;
    return {
        key: messageId ?? `${String(row.chat_id)}/${rootId ?? ""}`,
        channelId: String(row.chat_id),
        title: text(row.title),
        messageId,
        rootId,
        taskId: task == null || task === "" ? null : String(task),
        sender: userId ? { userId, name: text(row.sender_name) ?? "" } : null,
        parts: someOf(text(row.snippet) ?? "", words),
        at: Date.parse(text(row.sent_at) ?? "") || 0,
    };
}

/**
 * A result for a chat or a thread, as a server without one row per message gives it: it has no
 * writer. Its time is that of the last change, such as an edit or a new reply, which would be read
 * as the time it was written.
 */
function serverHit(row: Row, words: string[]): Hit {
    const messageId = text(row.message_id);
    const rootId = text(row.thread_id);
    return {
        key: messageId ?? `${String(row.chat_id)}/${rootId ?? ""}`,
        channelId: String(row.chat_id),
        title: text(row.title),
        messageId,
        rootId,
        taskId: null,
        sender: null,
        parts: someOf(text(row.snippet) ?? "", words),
        at: 0,
    };
}

/** The chats whose name has every word, in the order of the list. */
export function findChats(
    chats: Chat[],
    query: string,
    userId: string,
    words: Pick<RowWords, "self" | "unnamed">
): Chat[] {
    const wanted = wordsOf(query);
    if (!wanted.length) return [];
    return chats.filter((chat) => fits(chatName(chat, userId, words), wanted));
}
