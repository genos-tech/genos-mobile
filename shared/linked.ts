/**
 * The website counts messages in another way: a number in a link is a message's place in its chat,
 * or in a project chat a task's number. This finds the ids the app opens with.
 */
import { type Api, ApiError } from "./api";
import { ChatKind } from "./chats";

/** Where a link of the website leads. */
export interface Linked {
    /** The message the thread is about, when the link is into a thread. */
    rootId: string | null;
    /** Null: the chat or the thread itself, with no message marked. */
    messageId: string | null;
}

/** What a number in a link can be. */
export type NumberKey = "seq" | "task_id";

export interface LinkedStore {
    /**
     * The id of the message with that number in the chat, or in one thread of it, if the device
     * has it and it was not deleted.
     */
    numbered(
        channelId: string,
        key: NumberKey,
        value: number,
        rootId: string | null
    ): Promise<string | null>;
}

export interface LinkedOptions {
    store: LinkedStore;
    /** Null in a build with no servers. */
    api: Api | null;
    channelId: string;
    /** Undefined when the list does not have the chat. */
    kind: number | undefined;
    threadId?: string;
    messageId?: string;
}

export const isNumber = (value: string | undefined): value is string =>
    value !== undefined && /^\d+$/.test(value);

/**
 * The ids of what a link names. Null when it names something that is not there for this person.
 * Throws without an answer.
 */
export async function findLinked(options: LinkedOptions): Promise<Linked | null> {
    const { store, api, channelId, kind, threadId, messageId } = options;

    /** A number is a task's in a project chat, and a place in the chat everywhere else. */
    const keys: NumberKey[] =
        kind === ChatKind.project
            ? ["task_id"]
            : kind === undefined
              ? ["task_id", "seq"]
              : ["seq"];

    async function find(
        key: NumberKey,
        number: string,
        rootId: string | null
    ): Promise<string | null> {
        const stored = await store.numbered(channelId, key, Number(number), rootId);
        if (stored || !api) return stored;
        try {
            const path = `/api/v3/channels/${encodeURIComponent(channelId)}/messages/around/`;
            const answer = await api.get<{ messageId?: unknown } | null>(path, {
                [key]: number,
                before: "0",
                after: "0",
                ...(rootId && { thread_root_id: rootId }),
            });
            return typeof answer?.messageId === "string" ? answer.messageId : null;
        } catch (error) {
            // Not there for this person, or a server that cannot look a number up.
            if (error instanceof ApiError && error.kind === "not-found") return null;
            throw error;
        }
    }

    async function first(wanted: NumberKey[], number: string, rootId: string | null) {
        for (const key of wanted) {
            const id = await find(key, number, rootId);
            if (id) return id;
        }
        return null;
    }

    let rootId = threadId ?? null;
    if (isNumber(threadId)) {
        rootId = await first(keys, threadId, null);
        if (!rootId) return null;
    }
    if (!isNumber(messageId)) return { rootId, messageId: messageId ?? null };
    // In a thread a number is always a place. Its first message's own is not among the replies.
    if (rootId) return { rootId, messageId: await first(["seq"], messageId, rootId) };
    // A project chat's link can also have the number of a message that is no task's card.
    const found = await first(
        kind === ChatKind.project ? ["task_id", "seq"] : keys,
        messageId,
        null
    );
    return found ? { rootId, messageId: found } : null;
}
