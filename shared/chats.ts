/**
 * The person's chats, for the chat list. The device's copy is shown at once; the server's list
 * replaces it, and live events keep it right in between. The rules are the web client's: the last
 * line and the unread count follow the main timeline only, and one's own message is never unread.
 */
import { type Outcome, outcomeOf } from "./actions";
import { type Api, ApiError } from "./api";
import { createTurns } from "./in-turn";
import { inMainTimeline, isMessage, type Message } from "./messages";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export const ChatKind = { direct: 1, group: 2, project: 3, people: 4 } as const;

/** One row of `GET /api/v3/channels/`. */
export interface Chat {
    id: string;
    kind: number;
    unreadCount: number;
    latestMessage: Message | null;
    tsCreated: string;
    /** Kept on the device: the place of the newest unread message that names this person. */
    mentionedAt?: number | null;
    /** The place of the last message read in the chat itself; null when none was ever read. */
    lastReadSeq?: number | null;
    /** As the list said it: the place of the newest unread message that names this person. */
    unreadMentionSeq?: number | null;
    /** How many are in the chat; null for a direct message. */
    memberCount?: number | null;
    /** The person's own "unread" mark; absent from a server that has none. */
    markedUnread?: boolean;
    /** Everything else is kept as it came, for the screens that show it. */
    [field: string]: unknown;
}

/** Something new, or the person marked it unread by hand. The server counts its icon number so. */
export const isUnread = (chat: Chat): boolean =>
    chat.unreadCount > 0 || (chat.markedUnread === true && chat.latestMessage !== null);

export function isChat(value: unknown): value is Chat {
    const c = value as Partial<Chat> | null;
    return (
        !!c &&
        typeof c.id === "string" &&
        typeof c.kind === "number" &&
        typeof c.unreadCount === "number" &&
        (c.latestMessage === null || isMessage(c.latestMessage))
    );
}

export interface ChatListStore {
    /** Text typed and not sent, by chat. */
    drafts(): Promise<Record<string, string>>;
    setDraft(channelId: string, text: string): Promise<void>;
    chats(): Promise<Chat[]>;
    /** Rows that are new or changed, and the ids of rows that are gone, all or nothing. */
    putChats(changed: Chat[], gone: string[]): Promise<void>;
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
    /**
     * The place of a message, and how many messages of others in the main timeline come after it.
     * Null unless the device has every message from this one up to the place `latest`.
     */
    unreadAfter(
        channelId: string,
        messageId: string,
        userId: string,
        latest: number,
        /** The people this person blocked: their messages are not unread. */
        blocked?: string[]
    ): Promise<{ place: number; unread: number } | null>;
}

export interface ChatList {
    /** The pinned ones first, then newest first. */
    chats: Chat[];
    /** The ids of the chats this person pinned. */
    pinned: ReadonlySet<string>;
    /** The ids of the chats whose notifications this person turned off. */
    muted: ReadonlySet<string>;
    /** "ready" as soon as there is a copy to show, however old. */
    status: "loading" | "ready" | "failed";
    /** When the copy was last known to be right. */
    asOf: number | null;
    offline: boolean;
    drafts: Record<string, string>;
}

export interface ChatsOptions {
    store: ChatListStore;
    /** Null in a build with no servers. */
    api: Api | null;
    userId: string;
    teamId: string;
    /** Asks for the live events of a chat that appeared while connected. */
    subscribe?: (channelId: string) => void;
    /** Pins go over the live connection, so that the person's other devices hear of them. */
    send?: (name: string, payload: unknown) => Promise<unknown>;
    /** What was read here reaches the server before it is asked for its counts. */
    sendReads?: () => Promise<void>;
    /** The people this person blocked. The server leaves them out of its counts too. */
    blocked?: () => ReadonlySet<string>;
    /** The notification settings came with the muted chats: others need more of them. */
    onPreferences?: (answer: unknown) => void;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const AS_OF = "chats.as_of";
const PINNED = "chats.pinned";
const MUTED = "chats.muted";
const PREFERENCES = "/api/v2/user/notification-preferences/";
/** Several events often come together; one new list answers them all. */
const REFRESH_SOON_MS = 1_000;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

const time = (chat: Chat): number =>
    Date.parse(chat.latestMessage?.tsSent ?? chat.tsCreated ?? "") || 0;

/** The message's place in its chat. */
const place = (message: Message | null): number =>
    typeof message?.seq === "number" ? message.seq : 0;

const sender = (message: Message | null): string | undefined =>
    (message?.sender as { userId?: string } | null | undefined)?.userId;

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
    a.size === b.size && [...a].every((id) => b.has(id));

/** Ids as kept on the device. */
function storedIds(value: string | null): Set<string> {
    try {
        const ids: unknown = JSON.parse(value ?? "[]");
        return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []);
    } catch {
        return new Set();
    }
}

/** The chat ids of the rows the server answered with. */
function answeredIds(rows: unknown, field: string): Set<string> {
    if (!Array.isArray(rows)) throw new Error("not a list");
    return new Set(
        rows.flatMap((row: Record<string, unknown> | null) => {
            const id = row?.[field];
            return typeof id === "string" ? [id] : [];
        })
    );
}

export function createChats(options: ChatsOptions) {
    const { store, api, userId, teamId, subscribe = () => {} } = options;
    const { sendReads, send = async () => null, now = Date.now, onError = () => {} } = options;
    const { blocked = () => new Set<string>(), onPreferences = () => {} } = options;
    const inTurn = createTurns();
    const rows = new Map<string, Chat>();
    /** The messages counted as unread since the row came from the server, so none counts twice. */
    const counted = new Map<string, { upTo: number; ids: Set<string> }>();
    const listeners = new Set<() => void>();
    let state: ChatList = {
        chats: [],
        pinned: new Set(),
        muted: new Set(),
        status: "loading",
        asOf: null,
        offline: false,
        drafts: {},
    };
    let running: Promise<void> | null = null;
    let again = false;
    /** What happened while the list was being fetched: the answer may be from before it. */
    let arrived: Message[] = [];
    const left = new Set<string>();
    const deleted = new Set<string>();
    /**
     * The connection also brings events of the person's other teams. A chat with no row is looked
     * for once; when the list does not have it, its messages are left alone.
     */
    const wanted = new Set<string>();
    const elsewhere = new Set<string>();
    /** A list arrived on this connection, so up to now the copy is right. */
    let fresh = false;
    /** Opened before that list: a mark made elsewhere is taken off when the list brings it. */
    const openedEarly = new Set<string>();
    let timer: number | undefined;
    let pause = FIRST_PAUSE_MS;
    let stopped = false;

    /** On their way out of the list: an answer from before the server knew has them still. */
    const going = new Set<string>();
    /** The chats taken out of the list here, and whether each was pinned. */
    const hidden = new Map<string, boolean>();
    /** Pinned or unpinned while the list of pins was on its way: it may be from before. */
    let pinnedMeanwhile: Map<string, boolean> | null = null;
    let marksRead = 0;
    /** Counts the mutes made here: a list that was asked for before one is from before it. */
    let mutesMade = 0;
    let marksTimer: number | undefined;
    let marksPause = FIRST_PAUSE_MS;

    function publish(change: Partial<ChatList> = {}) {
        const pinned = change.pinned ?? state.pinned;
        const pin = (chat: Chat) => (pinned.has(chat.id) ? 1 : 0);
        state = {
            ...state,
            chats: [...rows.values()].sort(
                (a, b) => pin(b) - pin(a) || time(b) - time(a) || (a.id < b.id ? -1 : 1)
            ),
            ...change,
        };
        listeners.forEach((listener) => listener());
    }

    function setMarks(name: "pinned" | "muted", ids: ReadonlySet<string>) {
        if (sameIds(state[name], ids)) return;
        const key = name === "pinned" ? PINNED : MUTED;
        void store.setMark(key, JSON.stringify([...ids])).catch(onError);
        publish({ [name]: ids });
    }

    function pinned(channelId: unknown, on: boolean) {
        if (typeof channelId !== "string") return;
        pinnedMeanwhile?.set(channelId, on);
        const ids = new Set(state.pinned);
        if (on) ids.add(channelId);
        else ids.delete(channelId);
        setMarks("pinned", ids);
    }

    /**
     * The person's pins and mutes, which are not in the rows. When one of them cannot be read,
     * what the device has stays; the chat list does not wait for either.
     */
    async function readMarks(): Promise<void> {
        clearTimeout(marksTimer);
        if (!api || stopped) return;
        const read = ++marksRead;
        let failed = false;
        const fail = (error: unknown) => {
            failed = true;
            onError(error);
        };
        const meanwhile = new Map<string, boolean>();
        pinnedMeanwhile = meanwhile;
        const current = () => !stopped && read === marksRead;
        // One after the other: the other parts of the app ask at the same moment.
        await api
            .get<{ pins?: unknown }>("/api/v3/pins/")
            .then((answer) => {
                if (!current()) return;
                const ids = answeredIds(answer?.pins, "channelId");
                meanwhile.forEach((on, id) => (on ? ids.add(id) : ids.delete(id)));
                setMarks("pinned", ids);
            })
            .catch(fail);
        if (!current()) return;
        // Changes of the mutes are not announced: they are read with each connection.
        const made = mutesMade;
        await api
            .get<{ muted_chats?: unknown }>(PREFERENCES)
            .then((answer) => {
                if (current() && made === mutesMade)
                    setMarks("muted", answeredIds(answer?.muted_chats, "chat_id"));
                if (current()) onPreferences(answer);
            })
            .catch(fail);
        if (!current()) return;
        if (!failed) {
            marksPause = FIRST_PAUSE_MS;
            return;
        }
        marksTimer = setTimeout(() => void readMarks(), marksPause);
        marksPause = Math.min(marksPause * 2, LONGEST_PAUSE_MS);
    }

    const keep = (changed: Chat[], gone: string[] = []) =>
        void store.putChats(changed, gone).catch(onError);

    function put(chat: Chat) {
        rows.set(chat.id, chat);
        keep([chat]);
        publish();
    }

    const hiding = (channelId: string) =>
        `/api/v3/channels/${encodeURIComponent(channelId)}/hide/`;

    function failed(error: unknown): Outcome {
        onError(error);
        return error instanceof ApiError && error.kind === "offline" ? "offline" : "refused";
    }

    /** How a request went that changes one thing. */
    async function asked(request: () => Promise<unknown>): Promise<Outcome> {
        try {
            if (!api) throw new ApiError("offline");
            await request();
            return "done";
        } catch (error) {
            return failed(error);
        }
    }

    function drop(ids: string[]) {
        if (running) {
            ids.forEach((id) => left.add(id));
            again = true;
        }
        const known = ids.filter((id) => rows.delete(id));
        if (!known.length) return;
        keep([], known);
        publish();
    }

    const mentionsMe = (message: Message | null) =>
        !blocked().has(sender(message) as string) &&
        Array.isArray(message?.mentions) &&
        message.mentions.some(
            (m: { mentionedUserId?: string } | null) => m?.mentionedUserId === userId
        );

    const startCount = (chat: Chat) =>
        counted.set(chat.id, { upTo: place(chat.latestMessage), ids: new Set() });

    /** A row as the server sent it, with what only this device knows. */
    function fromServer(chat: Chat): Chat {
        const before = rows.get(chat.id);
        // The server counts what comes after the last message read, own ones included.
        const unreadCount = sender(chat.latestMessage) === userId ? 0 : chat.unreadCount;
        const latest = place(chat.latestMessage);
        let mentionedAt = before?.mentionedAt ?? null;
        if (chat.unreadMentionSeq !== undefined) {
            mentionedAt = chat.unreadMentionSeq;
        } else if (mentionsMe(chat.latestMessage)) {
            // A server that does not say it: only the last message tells.
            mentionedAt = latest;
        } else if (mentionedAt !== null) {
            const same =
                before?.unreadCount === unreadCount && place(before.latestMessage) === latest;
            // Otherwise it counts as read, unless the unread ones must reach back to it.
            if (!same && unreadCount <= latest - mentionedAt) mentionedAt = null;
        }
        return { ...chat, unreadCount, mentionedAt: unreadCount ? mentionedAt : null };
    }

    function created(message: Message) {
        if (!inMainTimeline(message) || message.deletedAt) return;
        const chat = rows.get(message.channelId);
        if (!chat) {
            if (elsewhere.has(message.channelId)) return;
            wanted.add(message.channelId);
            return refreshSoon();
        }
        const count = counted.get(chat.id);
        let { unreadCount, mentionedAt = null, latestMessage, lastReadSeq } = chat;
        if (!latestMessage || place(latestMessage) <= place(message)) latestMessage = message;
        if (sender(message) === userId) {
            if (latestMessage === message) {
                unreadCount = 0;
                mentionedAt = null;
                // Who writes has read what is before it.
                if (lastReadSeq !== undefined) lastReadSeq = place(message);
            }
        } else if (
            count &&
            place(message) > count.upTo &&
            !count.ids.has(message.id) &&
            !blocked().has(sender(message) as string)
        ) {
            count.ids.add(message.id);
            unreadCount += 1;
            if (mentionsMe(message)) mentionedAt = Math.max(mentionedAt ?? 0, place(message));
        }
        put({
            ...chat,
            latestMessage,
            unreadCount,
            mentionedAt,
            ...(lastReadSeq !== undefined && { lastReadSeq }),
        });
    }

    async function readUpTo(channelId: string, messageId: string) {
        for (;;) {
            const chat = rows.get(channelId);
            if (!chat) return;
            const latest = place(chat.latestMessage);
            const read =
                chat.latestMessage?.id === messageId
                    ? { place: latest, unread: 0 }
                    : await store.unreadAfter(channelId, messageId, userId, latest, [
                          ...blocked(),
                      ]);
            // Something else changed the row meanwhile: count again.
            if (rows.get(channelId) !== chat) continue;
            if (!read) return refreshSoon();
            // Never up: another device may be further behind than this one.
            const unreadCount = Math.min(chat.unreadCount, read.unread);
            const at = chat.mentionedAt ?? null;
            const mentionedAt = unreadCount && at !== null && at > read.place ? at : null;
            const known = chat.lastReadSeq;
            const lastReadSeq = known === undefined ? undefined : Math.max(known ?? 0, read.place);
            if (unreadCount === chat.unreadCount && mentionedAt === at && lastReadSeq === known) {
                return;
            }
            return put({
                ...chat,
                unreadCount,
                mentionedAt,
                ...(lastReadSeq !== undefined && { lastReadSeq }),
            });
        }
    }

    /** The words of a deleted message leave the list now; what comes before it, the server knows. */
    const blank = (message: Message): Message => ({
        ...message,
        body: [],
        bodyText: "",
        deletedAt: message.tsUpdated,
    });

    function gone(channelId: string, ids: string[]) {
        if (running) {
            ids.forEach((id) => deleted.add(id));
            again = true;
        }
        const chat = rows.get(channelId);
        if (!chat) return;
        const last = chat.latestMessage;
        if (last && ids.includes(last.id)) {
            put({ ...chat, latestMessage: blank(last) });
            refreshSoon();
        } else if (chat.unreadCount) {
            refreshSoon();
        }
    }

    function replace(answer: Chat[]) {
        const changed: Chat[] = [];
        const missing = new Set(rows.keys());
        for (const chat of answer) {
            if (left.has(chat.id) || going.has(chat.id)) continue;
            const next = fromServer(chat);
            const last = next.latestMessage;
            if (last && deleted.has(last.id)) next.latestMessage = blank(last);
            missing.delete(chat.id);
            startCount(next);
            // An unchanged row keeps its identity, so the screen has nothing to draw again.
            if (JSON.stringify(rows.get(chat.id)) === JSON.stringify(next)) continue;
            rows.set(chat.id, next);
            changed.push(next);
        }
        for (const id of missing) rows.delete(id);
        if (changed.length || missing.size) keep(changed, [...missing]);
    }

    function markRight() {
        const asOf = now();
        void store.setMark(AS_OF, String(asOf)).catch(onError);
        return asOf;
    }

    function showMarked(channelId: string, markedUnread: boolean) {
        const chat = rows.get(channelId);
        if (!chat || !!chat.markedUnread === markedUnread) return;
        // A list on its way may be from before this.
        if (running) again = true;
        put({ ...chat, markedUnread });
    }

    /** Marks a chat unread or takes the mark off: shown at once, taken back when not done. */
    function setUnread(channelId: string, on: boolean): Promise<Outcome> {
        return inTurn(`unread:${channelId}`, async () => {
            const before = !!rows.get(channelId)?.markedUnread;
            showMarked(channelId, on);
            try {
                if (!api) throw new ApiError("offline");
                const path = `/api/v3/channels/${channelId}/unread/`;
                await (on ? api.post(path, undefined) : api.delete(path));
            } catch (error) {
                showMarked(channelId, before);
                onError(error);
                return error instanceof ApiError && error.kind === "offline"
                    ? "offline"
                    : "refused";
            }
            // A list that was asked for before the server had it may have come meanwhile.
            showMarked(channelId, on);
            return "done";
        });
    }

    async function fetchList(from: Api) {
        do {
            again = false;
            arrived = [];
            left.clear();
            deleted.clear();
            const asked = [...wanted];
            await sendReads?.();
            const answer = await from.get<{ channels?: unknown }>("/api/v3/channels/", {
                team_id: teamId,
            });
            if (stopped) return;
            if (!Array.isArray(answer?.channels)) throw new Error("not a list of chats");
            replace(answer.channels.filter(isChat));
            for (const id of asked) {
                wanted.delete(id);
                if (!rows.has(id)) elsewhere.add(id);
            }
            const missed = arrived.filter((message) => !deleted.has(message.id));
            arrived = [];
            missed.forEach(created);
            fresh = true;
            for (const id of openedEarly)
                if (rows.get(id)?.markedUnread) void setUnread(id, false);
            openedEarly.clear();
            // The person's own connection says when it is offline again.
            publish({ status: "ready", asOf: markRight() });
        } while (again);
        pause = FIRST_PAUSE_MS;
    }

    function refresh(): Promise<void> {
        clearTimeout(timer);
        timer = undefined;
        if (!api || stopped) return Promise.resolve();
        if (running) {
            again = true;
            return running;
        }
        running = fetchList(api)
            .catch((error: unknown) => {
                onError(error);
                if (state.status === "loading") publish({ status: "failed" });
                if (stopped) return;
                later(pause);
                pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
            })
            .finally(() => {
                running = null;
            });
        return running;
    }

    /** The list, and with it the pins and mutes. */
    const refreshAll = async (): Promise<void> => {
        await Promise.all([refresh(), readMarks()]);
    };

    function later(ms: number) {
        if (timer !== undefined || stopped || !api) return;
        timer = setTimeout(() => {
            timer = undefined;
            void refresh();
        }, ms);
    }

    const refreshSoon = () => {
        // The answer on its way may be from before this change.
        if (running) again = true;
        else later(REFRESH_SOON_MS);
    };

    /** Who is in a chat of more than two is in its row: how many, and for some their names. */
    function membersChanged(channelId: string) {
        const kind = rows.get(channelId)?.kind;
        if (kind !== undefined && kind !== ChatKind.direct) refreshSoon();
    }

    function onEvent(name: string, payload: unknown) {
        const event = (payload ?? {}) as Record<string, unknown>;
        const channelId = typeof event.channelId === "string" ? event.channelId : null;
        const id = typeof event.id === "string" ? event.id : null;
        const appeared = () => {
            const other = typeof event.teamId === "string" && event.teamId !== teamId;
            // A direct chat names the team it was started in and is in every team both its
            // people are on: this team's list says whether it is one of them.
            if (other && event.kind !== ChatKind.direct) return;
            const appearing = channelId ?? id;
            if (appearing) {
                elsewhere.delete(appearing);
                if (other) wanted.add(appearing);
                subscribe(appearing);
            }
            refreshSoon();
        };
        switch (name) {
            case "pin.added":
                return pinned((event.pin as { channelId?: unknown } | null)?.channelId, true);
            case "pin.removed":
                return pinned(channelId, false);
            case "message.created":
                if (!isMessage(event)) return;
                if (running) arrived.push(event);
                return created(event);
            case "message.updated": {
                if (!isMessage(event)) return;
                const chat = rows.get(event.channelId);
                if (chat?.latestMessage?.id !== event.id) return;
                if (event.deletedAt) return gone(event.channelId, [event.id]);
                if (running) again = true;
                return put({ ...chat, latestMessage: event });
            }
            case "message.deleted":
                if (channelId && id) gone(channelId, [id]);
                return;
            case "messages.deleted":
                if (channelId && Array.isArray(event.messageIds)) {
                    gone(channelId, event.messageIds as string[]);
                }
                return;
            case "read.advanced":
                if (!channelId || event.threadRootId) return;
                if (typeof event.lastReadMessageId !== "string") return;
                if (running) again = true;
                void readUpTo(channelId, event.lastReadMessageId).catch(onError);
                return;
            case "channel.created":
            case "channel.appeared":
                return appeared();
            case "channel.updated": {
                const chat = id ? rows.get(id) : undefined;
                if (!chat) return;
                const fields = Object.entries(event).filter(
                    ([key, value]) =>
                        value !== undefined && !["latestMessage", "unreadCount"].includes(key)
                );
                put({ ...chat, ...Object.fromEntries(fields) });
                return refreshSoon();
            }
            case "channel.member_added": {
                const added = (event.member as { userId?: string } | null)?.userId;
                if (added === userId) return appeared();
                if (channelId) membersChanged(channelId);
                return;
            }
            case "channel.member_removed":
                if (!channelId) return;
                if (event.userId === userId) return drop([channelId]);
                return membersChanged(channelId);
            case "membership.removed":
                if (Array.isArray(event.channels)) {
                    drop(event.channels.map((c: { id?: unknown } | null) => String(c?.id ?? "")));
                }
        }
    }

    return {
        get: (): ChatList => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** The device's copy, before anything else happens. */
        async open() {
            const [chats, asOf, drafts, pins, mutes] = await Promise.all([
                store.chats(),
                store.mark(AS_OF),
                store.drafts(),
                store.mark(PINNED),
                store.mark(MUTED),
            ]);
            for (const chat of chats) {
                rows.set(chat.id, chat);
                startCount(chat);
            }
            const known = asOf !== null || !api;
            publish({
                status: known ? "ready" : "loading",
                asOf: Number(asOf) || null,
                drafts,
                pinned: storedIds(pins),
                muted: storedIds(mutes),
            });
        },

        refresh: refreshAll,
        onEvent,

        /** The person asked for another try: the screen shows that it is under way. */
        retry() {
            if (state.status === "failed") publish({ status: "loading" });
            return refreshAll();
        },

        /**
         * This person just started this chat, or opened it again: it belongs in the list now.
         * "elsewhere": it is a chat of another of their teams. "unread": the list could not be
         * read, so it will be there later.
         */
        async started(channelId: string): Promise<"listed" | "elsewhere" | "unread"> {
            elsewhere.delete(channelId);
            left.delete(channelId);
            subscribe(channelId);
            const before = state.asOf;
            await refresh();
            if (rows.has(channelId)) return "listed";
            return state.asOf === before ? "unread" : "elsewhere";
        },

        /** Shown at once, and taken back when the server did not do it. */
        pin(channelId: string, on: boolean): Promise<Outcome> {
            return inTurn("pins", async () => {
                const before = state.pinned.has(channelId);
                pinned(channelId, on);
                const ack = await send(on ? "pin.add" : "pin.remove", { channel_id: channelId });
                const outcome = outcomeOf(ack);
                if (outcome !== "done") pinned(channelId, before);
                return outcome;
            });
        },

        /**
         * Takes a direct chat, or one of several people, out of this person's list until someone
         * writes in it. Shown at once, and taken back when the server did not do it. The server
         * unpins it, so the way back pins it again.
         */
        async hide(channelId: string): Promise<Outcome> {
            const row = rows.get(channelId);
            const wasPinned = state.pinned.has(channelId);
            going.add(channelId);
            drop([channelId]);
            const outcome = await asked(() => api!.post(hiding(channelId), {}));
            going.delete(channelId);
            if (outcome === "done") {
                // Also out of an answer that is still on its way.
                drop([channelId]);
                hidden.set(channelId, wasPinned);
                if (wasPinned) pinned(channelId, false);
            } else {
                left.delete(channelId);
                if (row && !rows.has(channelId)) put(row);
            }
            return outcome;
        },

        async unhide(channelId: string): Promise<Outcome> {
            const outcome = await asked(() => api!.delete(hiding(channelId)));
            if (outcome !== "done") return outcome;
            await this.started(channelId);
            if (hidden.get(channelId)) void this.pin(channelId, true);
            hidden.delete(channelId);
            return outcome;
        },

        /**
         * The server keeps the muted chats as one list, so it is read right before it is changed:
         * the web may have added one. What it says of the others goes back as it came.
         */
        mute(chat: Pick<Chat, "id" | "kind">, name: string, on: boolean): Promise<Outcome> {
            return inTurn("mutes", async () => {
                const show = (value: boolean) => {
                    mutesMade += 1;
                    const ids = new Set(state.muted);
                    if (value) ids.add(chat.id);
                    else ids.delete(chat.id);
                    setMarks("muted", ids);
                };
                const before = state.muted.has(chat.id);
                show(on);
                try {
                    if (!api) throw new ApiError("offline");
                    const now = await api.get<{ muted_chats?: unknown }>(PREFERENCES);
                    // Never written over when it cannot be understood.
                    if (!Array.isArray(now?.muted_chats)) throw new Error("not a list");
                    const list = now.muted_chats as ({ chat_id?: unknown } | null)[];
                    const others = list.filter((row) => row?.chat_id !== chat.id);
                    const mine = { chat_type: chat.kind, chat_id: chat.id, chat_name: name };
                    await api.put(PREFERENCES, { muted_chats: on ? [...others, mine] : others });
                    // A list that was asked for meanwhile is from before it, too.
                    show(on);
                    return "done";
                } catch (error) {
                    show(before);
                    return failed(error);
                }
            });
        },

        unread: setUnread,

        /**
         * The person opened this chat: their mark on it goes. Without a connection it stays, for
         * the next time. Returns what to call when the chat is left.
         */
        opened(channelId: string): () => void {
            if (rows.get(channelId)?.markedUnread) void setUnread(channelId, false);
            else if (!fresh) openedEarly.add(channelId);
            return () => void openedEarly.delete(channelId);
        },

        /** The person has seen the chat up to this message, on this device. */
        read: (channelId: string, messageId: string) =>
            readUpTo(channelId, messageId).catch(onError),

        /** Kept on the device and shown in the list. An empty text removes it. */
        async saveDraft(channelId: string, text: string) {
            if ((state.drafts[channelId] ?? "") === text) return;
            const { [channelId]: _, ...others } = state.drafts;
            publish({ drafts: text ? { ...others, [channelId]: text } : others });
            await store.setDraft(channelId, text).catch(onError);
        },

        /** The live connection is up. What happened before that is in the new list. */
        onConnected() {
            fresh = false;
            elsewhere.clear();
            publish({ offline: false });
            return refreshAll();
        },

        /** The connection ended. Up to now the copy was right, if this connection made it so. */
        onDropped() {
            if (fresh && !stopped) publish({ asOf: markRight() });
            fresh = false;
        },

        /** There has been no connection for a while. */
        onOffline() {
            publish({
                offline: true,
                ...(state.status === "loading" && !running ? { status: "failed" } : {}),
            });
        },

        stop() {
            stopped = true;
            clearTimeout(marksTimer);
            clearTimeout(timer);
            timer = undefined;
        },
    };
}

export type Chats = ReturnType<typeof createChats>;
