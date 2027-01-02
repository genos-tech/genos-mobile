/**
 * "Ask your AI app" from a chat message or a thread reply (MIP-4345). The server files the ask when
 * the message arrives; this reads the person's own asks of one chat, for the line under those
 * messages. Nobody else is told anything.
 */
import { AI_APP_ID, type AiAsk, type AskAction } from "./ai-asks";
import { type Api, ApiError } from "./api";
import { appFamily } from "./via-app";

export type ChatAsk = Omit<AiAsk, "commentId"> & {
    messageId: string;
    /** What the AI app says came of it. */
    result: string | null;
};

export interface ChatAsks {
    /** Off, or a server that predates it: no "AI app" row and no lines. */
    supported: boolean;
    byMessage: ReadonlyMap<string, ChatAsk>;
}

export const NO_CHAT_ASKS: ChatAsks = { supported: false, byMessage: new Map() };

const PATH = "/api/v2/task/asks/chat/";
const STATES: readonly unknown[] = ["waiting", "seen", "done", "closed"];

const time = (value: unknown): number | null => {
    const at = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isNaN(at) ? null : at;
};

export function readChatAsks(answer: unknown): ChatAsks {
    const { supported, asks } = (answer ?? {}) as { supported?: unknown; asks?: unknown };
    if (!Array.isArray(asks)) return NO_CHAT_ASKS;
    const byMessage = new Map<string, ChatAsk>();
    for (const row of asks as (Record<string, unknown> | null)[]) {
        const { ask_id: id, message_id: messageId, state } = row ?? {};
        if (typeof id !== "number" || typeof messageId !== "string") continue;
        if (!STATES.includes(state)) continue;
        byMessage.set(messageId, {
            id,
            messageId,
            askerName: "",
            mine: true,
            state: state as ChatAsk["state"],
            seenAt: time(row!.seen_at),
            seenApp: appFamily(row!.seen_app) ?? null,
            doneAt: time(row!.done_at),
            doneApp: appFamily(row!.done_app) ?? null,
            result: typeof row!.result === "string" ? row!.result : null,
        });
    }
    return { supported: supported === true, byMessage };
}

/** Does a message body hold the "AI app" mention? */
export function asksAi(body: unknown): boolean {
    if (Array.isArray(body)) return body.some(asksAi);
    if (!body || typeof body !== "object") return false;
    const node = body as { type?: unknown; props?: { userId?: unknown } };
    if (node.type === "mention") return node.props?.userId === AI_APP_ID;
    return Object.values(body).some((value) => typeof value === "object" && asksAi(value));
}

export function createChatAsks({ api }: { api: Api | null }) {
    const chats = new Map<string, ChatAsks>();
    const reading = new Map<string, Promise<void>>();
    const listeners = new Set<() => void>();

    const read = async (channelId: string) => {
        if (!api) return;
        try {
            const next = readChatAsks(await api.get<unknown>(PATH, { channel_id: channelId }));
            chats.set(channelId, next);
        } catch (error) {
            // A server without it says so; any other failure keeps what is shown.
            if (!(error instanceof ApiError && error.kind === "not-found")) return;
            chats.set(channelId, NO_CHAT_ASKS);
        }
        listeners.forEach((listener) => listener());
    };

    /** Reads the chat's asks. Several askers at once share one request. */
    const load = (channelId: string): Promise<void> => {
        let pending = reading.get(channelId);
        if (!pending) {
            pending = read(channelId).finally(() => reading.delete(channelId));
            reading.set(channelId, pending);
        }
        return pending;
    };

    return {
        load,
        get: (channelId: string): ChatAsks => chats.get(channelId) ?? NO_CHAT_ASKS,
        subscribe(listener: () => void): () => void {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        /** The asker's Mark done, Cancel and Ask again. Rejects when it was not saved. */
        async act(channelId: string, askId: number, action: AskAction): Promise<void> {
            if (!api) throw new ApiError("offline");
            await api.post(PATH, { channel_id: channelId, ask_id: askId, action });
            // A read that started before the change would show the old state.
            await reading.get(channelId);
            await load(channelId);
        },
    };
}

export type ChatAsksStore = ReturnType<typeof createChatAsks>;
