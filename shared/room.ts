/**
 * One open chat: the part of its main timeline that is on the screen. The device's copy is read
 * page by page, and the server is asked for what is older than that. A change on the device
 * replaces only the messages it is about, so everything else keeps its identity and is not drawn
 * again.
 *
 * A chat can be opened at an old message. The server then gives the messages around it, which stay
 * apart from the device's copy (it has no gap) until the two meet.
 */
import { type Api, ApiError } from "./api";
import { chatMarks } from "./chat-profile";
import {
    inMainTimeline,
    isMessage,
    isOlder,
    type Message,
    type RoomStore,
    type StoreChange,
    type ThreadSummary,
    type Unsent,
} from "./messages";
import { fetchOlder } from "./older";

const PAGE = 40;
/** Around a message that is opened: a few after it, and enough before it to fill a screen. */
export const AFTER_FOUND = 10;
/** Asked for at once when scrolling up from a message that was opened. */
const OLDER_AROUND = 100;
/**
 * With a server that cannot give the messages around one: pages of 500 that are fetched to get to
 * it, before the person is asked. As on the web.
 */
const MOST_PAGES = 10;
/** The server counts unread messages to 100, so from there the place is not known. */
const TOO_MANY_UNREAD = 100;
/** A chat read anew during a look is looked through again, at most this often. */
const MOST_LOOKS = 3;
/** After every time there is: nothing is held back. */
const NO_END = "\uffff";

export interface RoomState {
    /** Newest first, without a gap. */
    messages: Message[];
    /** Written here and not confirmed yet, newest first. */
    unsent: Unsent[];
    /** "gone": the chat does not exist for this person. */
    status: "loading" | "ready" | "failed" | "gone";
    older: "more" | "loading" | "failed" | "end";
    /** What comes after the messages. Only a chat opened at an old message has more. */
    newer: "end" | "more" | "loading";
    /**
     * The message the chat was opened at. "missing": it was deleted, or is not for this person;
     * then the chat is as always. "far": not among many older ones yet, and it can go on.
     */
    target: null | "looking" | "here" | "missing" | "far" | "failed";
    /** The first message that was unread when the chat was opened. */
    newFrom: string | null;
    /** Who answered, by message. */
    threads: Record<string, ThreadSummary>;
    /** Messages with a reply from here that could not be sent. */
    failedIn: string[];
}

export interface RoomOptions {
    channelId: string;
    /** Opens the chat at this message instead of at its end. */
    at?: string;
    store: RoomStore;
    /** Null in a build with no servers. */
    api: Api | null;
    /** Fetches what is new in the chat. Whether that worked. */
    catchUp: (channelId: string) => Promise<boolean>;
    userId: string;
    /**
     * How many messages were unread when the chat was opened, up to its newest one then, and the
     * place of the last one read, where the server says it. Null when the list does not have the
     * chat.
     */
    unread: {
        count: number;
        upTo: Pick<Message, "tsSent" | "id"> | null;
        readSeq?: number | null;
    } | null;
    onError?: (error: unknown) => void;
}

export function createRoom(options: RoomOptions) {
    const { channelId, at, store, api, catchUp, userId, unread, onError = () => {} } = options;
    let state: RoomState = {
        messages: [],
        unsent: [],
        status: "loading",
        older: "more",
        newer: at ? "more" : "end",
        target: at ? "looking" : null,
        newFrom: null,
        threads: {},
        failedIn: [],
    };
    const listeners = new Set<() => void>();
    /**
     * The messages around the one that was opened, while they are apart from the chat's copy.
     * `older` and `newer`: there are more on that side. `alone`: only the message itself, as the
     * device had it, without an answer of the server.
     */
    let apart: { ids: string[]; older: boolean; newer: boolean; alone?: boolean } | null = null;
    /** A sent message stays the same row on the screen as when it was waiting. */
    const keys = new Map<string, string>();
    /** It is not known yet where the unread messages start. */
    let looking =
        unread !== null && (unread.readSeq !== undefined || unread.count < TOO_MANY_UNREAD);
    /** Everything new was fetched, so there is no gap to count over. */
    let settled = false;
    /** Up to when the copy took in what was apart. */
    let joinedTo = "";
    /** The chat as usually opened ends before the newest that the device has. */
    let cut = false;
    /** How often the chat's copy was read anew. */
    let reloads = 0;
    let closed = false;
    let detach = () => {};

    function publish(change: Partial<RoomState>) {
        if (closed) return;
        state = { ...state, ...change };
        // Not in the middle of the chat: there may be more unread ones after it.
        if (settled && looking && state.newer === "end") {
            const first = firstNew();
            looking = first === undefined;
            state.newFrom = first ?? null;
        }
        listeners.forEach((listener) => listener());
    }

    /** Undefined when that is further back than what is loaded. */
    function firstNew(): string | null | undefined {
        const { count, upTo, readSeq } = unread!;
        // The read position says it. With nothing unread, only what came since is new.
        const after = readSeq !== undefined && count > 0 ? (readSeq ?? 0) : null;
        let left = count;
        let first: string | null = null;
        for (const message of state.messages) {
            // Someone who wrote here had read what was before it.
            if ((message.sender as { userId?: string } | null)?.userId === userId) return first;
            if (after !== null) {
                if (Number(message.seq) <= after) return first;
            } else if (upTo && !isOlder(upTo, message)) {
                // What came after the count is new as well.
                if (left === 0) return first;
                left -= 1;
            }
            first = message.id;
        }
        return left === 0 || state.older === "end" ? first : undefined;
    }

    /** One change at a time, in the order they happened. */
    let queue: Promise<unknown> = Promise.resolve();
    function next<T>(work: () => Promise<T>): Promise<T | undefined> {
        const result = queue.then(() => (closed ? undefined : work()));
        queue = result.catch(onError);
        return queue as Promise<T | undefined>;
    }

    async function readUnsent(): Promise<Pick<RoomState, "unsent" | "failedIn">> {
        const here = (await store.unsent()).filter((one) => one.channelId === channelId);
        return {
            unsent: here.filter((one) => !one.parentId).reverse(),
            failedIn: here.flatMap((one) => (one.parentId && one.failed ? one.parentId : [])),
        };
    }

    const same = (a: Message | undefined, b: Message) =>
        a !== undefined && JSON.stringify(a) === JSON.stringify(b);

    /** Messages that did not change stay the same objects, so their rows are not drawn again. */
    function kept(messages: Message[]): Message[] {
        const before = new Map(state.messages.map((message) => [message.id, message]));
        return messages.map((message) => {
            const old = before.get(message.id);
            return old && same(old, message) ? old : message;
        });
    }

    /** The summaries with these messages read again. The others, and equal ones, stay the same. */
    async function threadsWith(messages: Message[], roots: Iterable<string> = []) {
        const answered = messages.filter((m) => Number(m.replyCount) > 0).map((m) => m.id);
        const ids = [...new Set([...answered, ...roots])];
        if (!ids.length) return state.threads;
        const found = await store.threads(ids);
        const changed = ids.filter(
            (id) => JSON.stringify(found[id]) !== JSON.stringify(state.threads[id])
        );
        if (!changed.length) return state.threads;
        const threads = { ...state.threads };
        for (const id of changed) {
            if (found[id]) threads[id] = found[id];
            else delete threads[id];
        }
        return threads;
    }

    async function readAll() {
        if (state.newer !== "end" || apart) {
            // The copy was replaced, and what is on the screen may have left it.
            if (!(await readAround()) && state.target === "here") {
                publish({ target: "looking" });
                void find();
            }
            return;
        }
        const end = await plainEnd();
        cut = end !== NO_END;
        const [messages, known] = await Promise.all([
            store.page(
                channelId,
                cut ? { tsSent: end, id: NO_END } : null,
                Math.max(PAGE, state.messages.length)
            ),
            store.cursor(channelId, "main"),
        ]);
        publish({
            threads: await threadsWith(messages),
            messages: kept(messages),
            older: "more",
            ...(known !== null && { status: "ready" as const }),
        });
    }

    /** Those that are apart and still to be shown, newest first. */
    async function apartRows(): Promise<Message[]> {
        const rows = await store.byIds(apart!.ids);
        return rows
            .filter((row) => row.channelId === channelId && inMainTimeline(row) && !row.deletedAt)
            .sort((a, b) => (isOlder(a, b) ? 1 : -1));
    }

    /**
     * The newest time up to which the copy has everything. What is newer than that and was kept on
     * the device can have a gap before it, until what is new is fetched.
     */
    async function knownTo(): Promise<string> {
        if (settled || !api) return NO_END;
        const cursor = (await store.cursor(channelId, "main")) ?? "";
        return cursor > joinedTo ? cursor : joinedTo;
    }

    /**
     * Where the chat as usually opened ends. A look-up can have saved messages from after a gap:
     * until what is new is fetched, they must not stand right after the older ones.
     */
    async function plainEnd(): Promise<string> {
        const since = api ? await store.mark(chatMarks.gap(channelId)) : null;
        if (since === null) return NO_END;
        const cursor = (await store.cursor(channelId, "main")) ?? "";
        return cursor > since || joinedTo > since ? NO_END : since;
    }

    /** Once they reach the chat's copy, they are part of it: what is before them is added to it. */
    async function join(): Promise<Message[]> {
        if (!apart || apart.alone) return [];
        const { id } = await store.oldest(channelId);
        const [first] = id ? await store.byIds([id]) : [];
        const rows = await apartRows();
        if (!first || !rows[0] || isOlder(rows[0], first)) return [];
        // From above too: they reach back to what the copy has, and what is after them is in it.
        const known = await knownTo();
        const reaches = !apart.older || rows.at(-1)!.tsSent <= known;
        const covered = !apart.newer || rows[0].tsSent <= known;
        if (!reaches || !covered) return [];
        const before = rows.filter((row) => isOlder(row, first));
        const end = !apart.older;
        if (before.length && !(await store.addOlder(channelId, first.id, before, end))) return [];
        apart = null;
        if (rows[0].tsSent > joinedTo) joinedTo = rows[0].tsSent;
        return rows;
    }

    /** The part of the chat with the message it was opened at. False when that is not here. */
    async function readAround(): Promise<boolean> {
        // As much on both sides as is there already: someone may be reading at its end.
        const joined = await join();
        const sides = [state.messages, joined].map((list) => {
            const place = list.findIndex((message) => message.id === at);
            return place < 0 ? [0, 0] : [place, list.length - 1 - place];
        });
        const newer = Math.max(AFTER_FOUND, ...sides.map((side) => side[0]!));
        const older = Math.max(PAGE, ...sides.map((side) => side[1]!));
        const messages = await store.around(channelId, at!, newer, older);
        // What is newer than the copy is complete can have a gap before it: it ends there.
        const known = await knownTo();
        const sure = messages?.filter((message) => message.tsSent <= known) ?? [];
        const after = sure.findIndex((message) => message.id === at);
        if (after < 0) return apart ? readApart() : false;
        apart = null;
        publish({
            messages: kept(sure),
            threads: await threadsWith(sure),
            status: "ready",
            older: "more",
            newer: after < newer && sure.length === messages!.length ? "end" : "more",
            target: "here",
        });
        return true;
    }

    async function readApart(): Promise<boolean> {
        const messages = await apartRows();
        // Deleted since, or the chat was fetched anew and they left the device.
        if (!messages.some((message) => message.id === at)) {
            apart = null;
            return false;
        }
        publish({
            messages: kept(messages),
            threads: await threadsWith(messages),
            status: "ready",
            older: apart!.older ? "more" : "end",
            newer: apart!.newer ? "more" : "end",
            target: "here",
        });
        return true;
    }

    /** One message with those just before and after it, kept on the device. */
    async function fetchAround(from: Api, id: string, before: number, after: number) {
        const path = `/api/v3/channels/${encodeURIComponent(channelId)}/messages/around/`;
        const answer = await from.get<Record<string, unknown> | null>(path, {
            message_id: id,
            before: String(before),
            after: String(after),
        });
        if (!Array.isArray(answer?.messages)) throw new ApiError("server");
        const messages = answer.messages
            .filter(isMessage)
            .filter((message) => message.channelId === channelId && inMainTimeline(message));
        await next(async () => {
            // Said before they are saved, so that no open view takes them in first.
            const known = await knownTo();
            const past = messages.length > 0 && messages.every((one) => one.tsSent > known);
            if (past && answer.hasOlder === true) {
                await store.setMark(chatMarks.gap(channelId), known);
            }
            await store.saveAll(messages);
        });
        return {
            ids: messages.map((message) => message.id),
            older: answer.hasOlder === true,
            newer: answer.hasNewer === true,
        };
    }

    /** More of them on one side, from the last one there. */
    async function fetchMore(from: Api, side: "older" | "newer") {
        const edge = side === "older" ? state.messages.at(-1) : state.messages[0];
        const count = side === "older" ? OLDER_AROUND : PAGE;
        const [before, after] = side === "older" ? [count, 0] : [0, count];
        const page = await fetchAround(from, edge!.id, before, after);
        await next(async () => {
            if (!apart) return;
            apart = {
                ...apart,
                ids: [...new Set([...apart.ids, ...page.ids])],
                [side]: page[side],
            };
            await readAround();
        });
    }

    /** Without an answer, the message itself when the device has it, with nothing around it. */
    async function readAlone(): Promise<boolean> {
        const [row] = await store.byIds([at!]);
        if (!row || row.channelId !== channelId || !inMainTimeline(row) || row.deletedAt) {
            return false;
        }
        apart = { ids: [row.id], older: true, newer: true, alone: true };
        await readApart();
        publish({ older: "failed" });
        return true;
    }

    /** The end of the chat, as if it had been opened without a message. */
    async function giveUp() {
        await next(async () => {
            apart = null;
            publish({ target: "missing", newer: "end" });
            await readAll();
        });
    }

    /** With a server that cannot give the messages around one: older pages until it is there. */
    async function pageBackTo(from: Api) {
        const path = `/api/v3/messages/${encodeURIComponent(at!)}/`;
        const message = await from.get<unknown>(path);
        const shown =
            isMessage(message) &&
            message.channelId === channelId &&
            inMainTimeline(message) &&
            !message.deletedAt;
        if (!shown) return await giveUp();
        for (let page = 0; page < MOST_PAGES && !closed; page += 1) {
            const more = await fetchOlder(from, store, channelId);
            if (await next(readAround)) return;
            if (!more) return await giveUp();
        }
        publish({ target: "far" });
    }

    /** One look for the message. "again": the copy was read anew meanwhile, so it says nothing. */
    async function look(): Promise<"again" | void> {
        const before = reloads;
        try {
            if (!apart?.alone && (await next(readAround))) return;
            if (!api) return await giveUp();
            // The chat itself could not be loaded, so there is nothing to go back from.
            if (state.status !== "ready") return publish({ target: "failed" });
            let around;
            try {
                around = await fetchAround(api, at!, PAGE, PAGE);
            } catch (error) {
                // A server without this answers a 404 that is not the API's own.
                const old =
                    error instanceof ApiError && error.kind === "not-found" && !error.fromApi;
                if (old) return await pageBackTo(api);
                throw error;
            }
            const found = await next(async () => {
                apart = around;
                return readAround();
            });
            if (found || closed) return;
            // What was brought can have left the device with the old copy.
            if (reloads !== before) return "again";
            return await giveUp();
        } catch (error) {
            if (error instanceof ApiError && error.fromApi) return await giveUp();
            onError(error);
            // The message stays on the screen when it is there already.
            if (apart?.alone) return publish({ older: "failed" });
            if (await next(readAlone)) return;
            publish({ target: "failed" });
        }
    }

    let finding: Promise<void> | null = null;
    /** Brings the message the chat was opened at to the screen, with those around it. */
    function find(): Promise<void> {
        finding ??= (async () => {
            for (let looks = 1; (await look()) === "again" && !closed; looks += 1) {
                if (looks === MOST_LOOKS) return publish({ target: "failed" });
            }
        })().finally(() => (finding = null));
        return finding;
    }

    async function readSome(ids: string[]): Promise<Pick<RoomState, "messages" | "threads">> {
        const rows = new Map((await store.byIds(ids)).map((row) => [row.id, row]));
        const about = new Set(ids);
        const known = new Map(
            state.messages.filter((m) => about.has(m.id)).map((message) => [message.id, message])
        );
        const oldest = state.messages.at(-1);
        const newest = state.messages[0];
        const end = apart ? NO_END : await plainEnd();
        const shown = [...rows.values()].filter(
            (row) =>
                row.channelId === channelId &&
                inMainTimeline(row) &&
                !row.deletedAt &&
                // Not right after a gap. What was sent from here is shown where it was typed.
                (row.tsSent <= end || known.has(row.id) || keys.has(row.id)) &&
                // What is older or newer than the loaded part comes with its page.
                (known.has(row.id) || !oldest || state.older === "end" || isOlder(oldest, row)) &&
                (state.newer === "end" || (!!newest && !isOlder(newest, row)))
        );
        const unchanged =
            shown.length === known.size && shown.every((row) => same(known.get(row.id), row));
        const roots = [...rows.values()].flatMap((row) =>
            row.channelId === channelId && typeof row.threadRootId === "string"
                ? row.threadRootId
                : []
        );
        const threads = await threadsWith(shown, roots);
        if (unchanged) return { messages: state.messages, threads };
        if (apart) apart.ids = [...new Set([...apart.ids, ...shown.map((row) => row.id)])];
        const messages = state.messages.filter((message) => !known.has(message.id));
        for (const row of shown) {
            // Nearly always at the start, where the newest are.
            const at = messages.findIndex((message) => isOlder(message, row));
            messages.splice(at < 0 ? messages.length : at, 0, row);
        }
        return { messages, threads };
    }

    async function apply(change: StoreChange) {
        switch (change.kind) {
            case "messages": {
                const read = await readSome(change.ids);
                if (read.messages !== state.messages || read.threads !== state.threads) {
                    publish(read);
                }
                return;
            }
            case "confirmed": {
                if (state.unsent.some((u) => u.correlationId === change.correlationId)) {
                    keys.set(change.id, change.correlationId);
                }
                const read = await readSome([change.id]);
                publish({ ...read, ...(await readUnsent()) });
                return;
            }
            case "unsent":
                return publish(await readUnsent());
            case "chat":
                if (change.channelId === channelId) await readAll();
                return;
            case "forgotten":
                if (change.channelId === channelId) publish({ messages: [], status: "gone" });
        }
    }

    /** Asks for what is new. It says when that failed only if there is nothing else to show. */
    async function update() {
        const done = await catchUp(channelId);
        await next(async () => {
            settled ||= done;
            if (state.status === "loading") {
                const known = await store.cursor(channelId, "main");
                publish({ status: known !== null || (done && !api) ? "ready" : "failed" });
            } else {
                publish({});
            }
            // What was apart for want of the news can be part of the copy now.
            // One shown alone waits for a connection, as said under it.
            // And so can what was held back after a gap.
            if (done && (apart ? !apart.alone : cut)) await readAll();
        });
    }

    const readOlder = () =>
        next(async () => {
            const page = await store.page(channelId, state.messages.at(-1) ?? null, PAGE);
            if (page.length) {
                const threads = await threadsWith(page);
                publish({ messages: [...state.messages, ...page], older: "more", threads });
            }
            return page.length > 0;
        });

    return {
        channelId,
        get: (): RoomState => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        keyOf: (message: Message): string => keys.get(message.id) ?? message.id,

        async open() {
            closed = false;
            detach = store.onChange((change) => {
                // Counted at once: a look under way has to know.
                if (change.kind === "chat" && change.channelId === channelId) reloads += 1;
                void next(() => apply(change));
            });
            await next(async () => {
                publish(await readUnsent());
                await readAll();
                // The chat has a copy already: the message is asked for while what is new is.
                if (
                    state.target === "looking" &&
                    (await store.cursor(channelId, "main")) !== null
                ) {
                    publish({ status: "ready" });
                }
            });
            const early = state.target === "looking" && state.status === "ready" ? find() : null;
            await update();
            await early;
            if (state.target === "looking") await find();
        },

        /** Another try after a failure. */
        async retry() {
            if (state.target === "failed" || state.target === "far") {
                publish({ target: "looking" });
            }
            if (state.status === "failed") publish({ status: "loading" });
            if (state.target !== "looking" || !settled) await update();
            if (state.target === "looking") await find();
        },

        /** The connection is back: what failed without it is tried again. */
        async onConnected() {
            if (apart?.alone) return await find();
            if (state.older === "failed") publish({ older: "more" });
            const failed = state.status === "failed" || state.target === "failed";
            if (failed || !settled) await this.retry();
        },

        async loadOlder() {
            if (state.older === "loading" || state.older === "end") return;
            if (state.status !== "ready" || state.target === "looking") return;
            publish({ older: "loading" });
            try {
                if (apart?.alone) return await find();
                if (apart) return await fetchMore(api!, "older");
                if (await readOlder()) return;
                const asked = api ? await fetchOlder(api, store, channelId) : false;
                if (asked && (await readOlder())) return;
                const { end } = await store.oldest(channelId);
                publish({ older: end || !asked ? "end" : "more" });
            } catch (error) {
                onError(error);
                publish({ older: "failed" });
            }
        },

        async loadNewer() {
            if (state.newer !== "more" || state.target !== "here" || apart?.alone) return;
            publish({ newer: "loading" });
            if (apart) {
                try {
                    await fetchMore(api!, "newer");
                } catch (error) {
                    onError(error);
                    publish({ newer: "more" });
                }
                return;
            }
            await next(async () => {
                // The list may have been read again since, by what was waiting before this.
                const newest = state.messages[0];
                if (state.newer !== "loading" || state.target !== "here" || !newest) return;
                try {
                    const known = await knownTo();
                    const more = await store.newer(channelId, newest, PAGE);
                    const page = more.filter((message) => message.tsSent <= known);
                    const threads = await threadsWith(page);
                    publish({
                        messages: [...page, ...state.messages],
                        // Those held back are still to come.
                        newer: page.length === more.length && page.length < PAGE ? "end" : "more",
                        threads,
                    });
                } catch (error) {
                    onError(error);
                    publish({ newer: "more" });
                }
            });
        },

        close() {
            closed = true;
            detach();
        },
    };
}

export type Room = ReturnType<typeof createRoom>;
