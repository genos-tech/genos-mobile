/**
 * The messages pinned in a chat for everyone in it. The device keeps the list it saw last. The
 * live events say only that something was pinned, so the list is then read again. A server that
 * does not know pins leaves a chat without a list, and then nothing offers to pin.
 */
import { type Outcome, outcomeOf } from "./actions";
import { type Api, ApiError } from "./api";
import { chatMarks } from "./chat-profile";
import { createTurns } from "./in-turn";
import { isMessage, type Message } from "./messages";

export interface Pin {
    message: Message;
    /** Who pinned it; empty when that account was deleted. */
    by: string;
}

export interface Pins {
    /** The newest pin first. */
    list: Pin[];
    /** How many are older than what this person's plan shows. */
    hidden: number;
    /** How many a chat can have. */
    limit: number;
}

/** "full": the chat has as many as it can. */
export type PinOutcome = Outcome | "full";

export interface ChatPinsOptions {
    store: {
        mark(key: string): Promise<string | null>;
        setMark(key: string, value: string): Promise<void>;
    };
    /** Null in a build with no servers. */
    api: Api | null;
    send: (name: string, payload: unknown) => Promise<unknown>;
    /** The person's own name, for a pin of theirs until the server has it. */
    myName: string;
    onError?: (error: unknown) => void;
}

const LIMIT = 50;
/** The server's own word for it, at the start of its answer. */
const FULL = "PIN_LIMIT_REACHED";

const DELETED = ["message.deleted", "messages.deleted"];
const idsOf = ({ id, messageIds }: Record<string, unknown>): unknown[] =>
    Array.isArray(messageIds) ? messageIds : [id];

/** A reply cannot be pinned, also not one that was sent to the chat as well. */
export const canPin = (message: Message): boolean => !message.isThreadReply && !message.deletedAt;

function readPins(answer: unknown): Pins {
    const { pins, hiddenCount, limit } = (answer ?? {}) as Record<string, unknown>;
    if (!Array.isArray(pins)) throw new ApiError("server");
    return {
        list: pins.flatMap((pin: Record<string, unknown> | null) => {
            const message = pin?.message;
            if (!isMessage(message) || message.deletedAt) return [];
            const { username } = (pin?.pinnedBy ?? {}) as { username?: unknown };
            return { message, by: typeof username === "string" ? username : "" };
        }),
        hidden: Number(hiddenCount) || 0,
        limit: Number(limit) || LIMIT,
    };
}

export type ChatPins = ReturnType<typeof createChatPins>;

export function createChatPins(options: ChatPinsOptions) {
    const { store, api, send, myName, onError = () => {} } = options;
    const listeners = new Set<() => void>();
    const inTurn = createTurns();
    const known = new Map<string, Pins>();
    /** How many screens show something of a chat's pins. */
    const watched = new Map<string, number>();
    /** The chats whose pins could not be read at the last try. */
    const failing = new Set<string>();
    /** Counts the changes made here: a list that was asked for before one is from before it. */
    let changes = 0;

    function put(channelId: string, pins: Pins | undefined) {
        if (pins) known.set(channelId, pins);
        else known.delete(channelId);
        listeners.forEach((listener) => listener());
    }

    function fails(channelId: string, failed: boolean) {
        if (failing.has(channelId) === failed) return;
        if (failed) failing.add(channelId);
        else failing.delete(channelId);
        listeners.forEach((listener) => listener());
    }

    function keep(channelId: string, pins: Pins | null) {
        void store
            .setMark(chatMarks.pins(channelId), pins ? JSON.stringify(pins) : "")
            .catch(onError);
    }

    async function load(channelId: string): Promise<void> {
        if (!api) return;
        for (;;) {
            const before = changes;
            let pins: Pins;
            try {
                pins = readPins(
                    await api.get<unknown>(
                        `/api/v3/channels/${encodeURIComponent(channelId)}/message_pins/`
                    )
                );
            } catch (error) {
                if (error instanceof ApiError && error.kind === "not-found" && error.fromApi) {
                    // An older server, or a chat this person is no longer in.
                    put(channelId, undefined);
                    keep(channelId, null);
                    fails(channelId, true);
                    return;
                }
                throw error;
            }
            if (changes !== before) continue;
            if (watched.has(channelId)) put(channelId, pins);
            keep(channelId, pins);
            fails(channelId, false);
            return;
        }
    }
    const reload = (channelId: string) =>
        void load(channelId).catch((error: unknown) => {
            onError(error);
            fails(channelId, true);
        });

    function change(channelId: string, next: (list: Pin[]) => Pin[]) {
        const pins = known.get(channelId);
        if (!pins) return;
        changes += 1;
        const changed = { ...pins, list: next(pins.list) };
        put(channelId, changed);
        keep(channelId, changed);
    }

    async function forgetDeleted(channelId: string, event: Record<string, unknown>) {
        changes += 1;
        const kept = await store.mark(chatMarks.pins(channelId));
        if (!kept) return;
        const pins = JSON.parse(kept) as Pins;
        const ids = idsOf(event);
        const list = pins.list.filter((pin) => !ids.includes(pin.message.id));
        if (list.length < pins.list.length) keep(channelId, { ...pins, list });
    }

    return {
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** Null while it is not known. */
        get: (channelId: string): Pins | null => known.get(channelId) ?? null,

        has: ({ channelId, id }: Pick<Message, "channelId" | "id">): boolean =>
            !!known.get(channelId)?.list.some((pin) => pin.message.id === id),

        /** From here on the list of this chat is kept right, until the answer is called. */
        watch(channelId: string): () => void {
            const first = !watched.has(channelId);
            watched.set(channelId, (watched.get(channelId) ?? 0) + 1);
            if (first) {
                void store
                    .mark(chatMarks.pins(channelId))
                    .then((kept) => {
                        if (kept && watched.has(channelId) && !known.has(channelId)) {
                            put(channelId, JSON.parse(kept) as Pins);
                        }
                    })
                    .catch(onError)
                    .then(() => reload(channelId));
            }
            let over = false;
            return () => {
                if (over) return;
                over = true;
                const left = (watched.get(channelId) ?? 1) - 1;
                if (left) return void watched.set(channelId, left);
                watched.delete(channelId);
                known.delete(channelId);
                failing.delete(channelId);
            };
        },

        failed: (channelId: string): boolean => failing.has(channelId),

        retry(channelId: string) {
            fails(channelId, false);
            reload(channelId);
        },

        /** Shown at once, and taken back when the server did not do it. */
        pin(message: Message, on: boolean): Promise<PinOutcome> {
            const { id, channelId } = message;
            return inTurn(id, async () => {
                const before = known.get(channelId)?.list ?? [];
                const at = before.findIndex((pin) => pin.message.id === id);
                if (on && at < 0) {
                    change(channelId, (list) => [{ message, by: myName }, ...list]);
                } else if (!on) {
                    change(channelId, (list) => list.filter((pin) => pin.message.id !== id));
                }
                const ack = await send(on ? "message_pin.add" : "message_pin.remove", {
                    message_id: id,
                }).catch(() => null);
                const outcome = outcomeOf(ack);
                if (outcome === "done") return outcome;
                // Only this one: others may have come and gone meanwhile.
                const was = before[at];
                change(channelId, (list) => {
                    const others = list.filter((pin) => pin.message.id !== id);
                    return was ? [...others.slice(0, at), was, ...others.slice(at)] : others;
                });
                reload(channelId);
                const said = String((ack as { message?: unknown } | null)?.message ?? "");
                return said.includes(FULL) ? "full" : outcome;
            });
        },

        onEvent(name: string, payload: unknown) {
            const event = (payload ?? {}) as Record<string, unknown>;
            const { channelId } = event;
            if (typeof channelId !== "string") return;
            if (!watched.has(channelId)) {
                // What was deleted does not stay on the device in a list nobody looks at.
                if (DELETED.includes(name)) void forgetDeleted(channelId, event).catch(onError);
                return;
            }
            if (name === "message_pin.added" || name === "message_pin.removed") {
                return reload(channelId);
            }
            const ids = idsOf(event);
            const pinned = known.get(channelId)?.list.some((pin) => ids.includes(pin.message.id));
            if (!pinned) return;
            if (DELETED.includes(name) || (name === "message.updated" && event.deletedAt)) {
                change(channelId, (list) => list.filter((pin) => !ids.includes(pin.message.id)));
            } else if (name === "message.updated" && isMessage(event)) {
                change(channelId, (list) =>
                    list.map((pin) =>
                        pin.message.id === event.id ? { ...pin, message: event } : pin
                    )
                );
            }
        },

        /** What was pinned without a connection was not heard of. */
        onConnected() {
            for (const channelId of watched.keys()) reload(channelId);
        },
    };
}
