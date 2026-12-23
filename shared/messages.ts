/** The shape of chat messages as genos-api and genos-sockets send them. */
export interface Message {
    id: string;
    channelId: string;
    isThreadReply: boolean;
    tsSent: string;
    tsUpdated: string;
    deletedAt: string | null;
    /** Everything else is kept as it came, for the screens that show it. */
    [field: string]: unknown;
}

/** The answer of the two catch-up endpoints (top-level messages, thread replies). */
export interface Delta {
    server_time: string;
    force_full_reload?: boolean;
    retention?: { cutoff?: string | null } | null;
    data: {
        messages?: unknown[];
        deletes?: unknown[];
        reactions_changed?: unknown[];
    };
}

export type Timeline = "main" | "threads";

export function isMessage(value: unknown): value is Message {
    const m = value as Partial<Message> | null;
    return (
        !!m &&
        typeof m.id === "string" &&
        typeof m.channelId === "string" &&
        typeof m.tsSent === "string" &&
        typeof m.tsUpdated === "string"
    );
}

/** A reply shows in its chat only when its writer sent it there too. */
export const inMainTimeline = (message: Message): boolean =>
    !message.isThreadReply || message.alsoInChannel === true;

/** A message written on this device that the server has not confirmed yet. */
export interface Unsent {
    /** Sent with every attempt. The server keeps one message for one id, so a repeat is safe. */
    correlationId: string;
    channelId: string;
    parentId: string | null;
    body: unknown[];
    bodyText: string;
    createdAt: number;
    /** It will not be sent: refused, or its chat left the device. The text stays. */
    failed: boolean;
}

/** Where messages are kept on the device. */
export interface ChatStore {
    channels(): Promise<string[]>;
    cursor(channelId: string, timeline: Timeline): Promise<string | null>;
    /** One catch-up answer, applied all or nothing. */
    applyDelta(channelId: string, timeline: Timeline, delta: Delta): Promise<void>;
    /** A message sent live. An older copy never replaces a newer one. */
    save(message: Message): Promise<void>;
    messages(channelId: string): Promise<Message[]>;
    /** Messages deleted for good. */
    remove(ids: string[]): Promise<void>;
    /** New values for some fields of a stored message, if it is stored. */
    patch(id: string, fields: Record<string, unknown>): Promise<void>;
    /** The chat's copy leaves the device. What was not sent stays, marked failed. */
    forget(channelId: string): Promise<void>;
    addUnsent(unsent: Unsent): Promise<void>;
    unsent(): Promise<Unsent[]>;
    removeUnsent(correlationId: string): Promise<void>;
    failUnsent(correlationId: string): Promise<void>;
    /** One remembered value, such as when something was last fetched. */
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}
