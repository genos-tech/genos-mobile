/** One line of a conversation: a message, or one that is not on the server yet. */
import type { Message, Unsent } from "@shared/messages";

export type Item = Message | Unsent;
export const isUnsent = (item: Item): item is Unsent => "correlationId" in item;
export const sentAt = (item: Item): number =>
    isUnsent(item) ? item.createdAt : Date.parse(item.tsSent) || 0;
