/** Brings a page of older messages of a chat to the device. */
import type { Api } from "./api";
import { isMessage, type RoomStore } from "./messages";

export type OlderStore = Pick<RoomStore, "oldest" | "addOlder">;

/** False when there is nothing older. */
export async function fetchOlder(
    api: Api,
    store: OlderStore,
    channelId: string
): Promise<boolean> {
    const { id, end } = await store.oldest(channelId);
    if (end || !id) return false;
    const answer = await api.get<{ messages?: unknown; hasMore?: unknown }>(
        `/api/v3/channels/${encodeURIComponent(channelId)}/messages/older/`,
        { before: id }
    );
    if (!Array.isArray(answer?.messages)) throw new Error("not a page of messages");
    const messages = answer.messages.filter(isMessage);
    await store.addOlder(channelId, id, messages, answer.hasMore !== true);
    return true;
}
