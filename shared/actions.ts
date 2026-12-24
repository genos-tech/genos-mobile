/**
 * What a person does to a message that is already there. The device shows it at once where that is
 * safe, and takes it back when the server does not agree. None of this waits for a connection: a
 * change to what others already see would come as a surprise much later.
 */
import { isMessage, type Message } from "./messages";
import { type Reaction, type ReactionChange, reactionsOf } from "./reactions";

export interface ActionStore {
    save(message: Message): Promise<void>;
    patch(id: string, fields: Record<string, unknown>): Promise<void>;
    react(id: string, change: ReactionChange): Promise<void>;
    byIds(ids: string[]): Promise<Message[]>;
}

export type Outcome = "done" | "offline" | "refused";

export interface ActionsOptions {
    store: ActionStore;
    send: (name: string, payload: unknown) => Promise<unknown>;
    me: { userId: string; userName: string };
    /** Without an answer it is not known what the server did, so the chat is asked. */
    refresh: (channelId: string) => Promise<unknown>;
    now?: () => number;
}

/** The web's rule: the writer, and not once others have answered it. */
export const canDelete = (message: Message, userId: string): boolean =>
    isMine(message, userId) && Number(message.replyCount ?? 0) < 2;

export const isMine = (message: Message, userId: string): boolean =>
    (message.sender as { userId?: string } | null)?.userId === userId;

const outcomeOf = (ack: unknown): Outcome =>
    !ack ? "offline" : (ack as { ok?: boolean }).ok ? "done" : "refused";

/** Which chat a message is in, as every event wants it. */
const place = (message: Message) => ({
    message_id: message.id,
    channel_id: message.channelId,
    channel_kind: message.channelKind,
});

export function createActions({ store, send, me, refresh, now = Date.now }: ActionsOptions) {
    /** One at a time for each message, so two quick taps end as the person saw them. */
    const running = new Map<string, Promise<unknown>>();
    function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
        const result = (running.get(id) ?? Promise.resolve()).then(work, work);
        const last = result
            .catch(() => {})
            .then(() => {
                if (running.get(id) === last) running.delete(id);
            });
        running.set(id, last);
        return result;
    }

    /** Sends one change and says how it went. */
    async function ask(message: Message, name: string, payload: object) {
        const ack = await send(name, payload);
        const outcome = outcomeOf(ack);
        if (outcome === "offline") void refresh(message.channelId);
        return { outcome, data: (ack as { data?: unknown } | null)?.data };
    }

    return {
        /** Adds the person's reaction, or takes it back when it is there. */
        react(message: Message, emoji: string): Promise<Outcome> {
            const mineIn = (one: Message): Reaction | undefined =>
                reactionsOf(one).find((r) => r.emoji === emoji && r.user?.userId === me.userId);
            // What the person saw when they tapped says what they want.
            const wanted = !mineIn(message);
            return inTurn(message.id, async () => {
                // An earlier tap can have ended differently, so what to undo is only known now.
                const [now = message] = await store.byIds([message.id]);
                const before = mineIn(now);
                const reaction = before ?? { id: `mine-${emoji}`, emoji, user: me };
                const add: ReactionChange = { kind: "add", reaction };
                const remove: ReactionChange = { kind: "remove", userId: me.userId, emoji };
                await store.react(message.id, wanted ? add : remove);
                const name = wanted ? "reaction.add" : "reaction.remove";
                const { outcome } = await ask(message, name, { ...place(message), emoji });
                if (outcome !== "done") await store.react(message.id, before ? add : remove);
                return outcome;
            });
        },

        /** The new text shows when the server has it; until then the old one is the true one. */
        edit(message: Message, body: unknown[], bodyText: string): Promise<Outcome> {
            return inTurn(message.id, async () => {
                const { outcome, data } = await ask(message, "message.edit", {
                    message_id: message.id,
                    body,
                    body_text: bodyText,
                });
                if (outcome === "done" && isMessage(data)) await store.save(data);
                return outcome;
            });
        },

        remove(message: Message): Promise<Outcome> {
            return inTurn(message.id, async () => {
                const { outcome } = await ask(message, "message.delete", {
                    ...place(message),
                    parent_id: message.isThreadReply ? (message.parentId ?? null) : null,
                });
                if (outcome === "done") {
                    await store.patch(message.id, {
                        deletedAt: new Date(now()).toISOString(),
                        body: [],
                        bodyText: "",
                    });
                }
                return outcome;
            });
        },
    };
}

export type Actions = ReturnType<typeof createActions>;
