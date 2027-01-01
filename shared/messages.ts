/** The shape of chat messages as genos-api and genos-sockets send them. */
import type { NoRoom } from "./no-room";
import type { ReactionChange } from "./reactions";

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
    /** What this person's plan hides: `truncated` when there is something older than `days`. */
    retention?: { cutoff?: string | null; days?: number; truncated?: boolean } | null;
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

/** A picture or file that was chosen on this device for a message. */
export interface Attachment {
    /** Its place on the device. */
    id: string;
    name: string;
    mime: string;
    /** In bytes. */
    size: number;
    /** In pixels. */
    width?: number;
    height?: number;
    /** By its content: whether it can be drawn, and whether the system's viewer may show it. */
    picture: boolean;
    viewable: boolean;
    /** Where the server has it, once it is there. */
    url?: string;
    /** Set for one that is not a file of this device but has an address already, such as a GIF. */
    linked?: { preview: string };
}

/** Why a file will not be taken, however often it is sent. */
export type SendProblem =
    | { kind: "too-large"; limitMb: number | null }
    /** No room for it until files are deleted, or until later. It is sent again by hand. */
    | { kind: "no-room"; why: NoRoom }
    /** It is no longer on the device. */
    | { kind: "missing" }
    /** A cropped photo the server cannot process. */
    | { kind: "cropped" }
    | { kind: "refused" };

/** A message written on this device that the server has not confirmed yet. */
export interface Unsent {
    /** Sent with every attempt. The server keeps one message for one id, so a repeat is safe. */
    correlationId: string;
    channelId: string;
    parentId: string | null;
    /** A reply that is to stand in the chat as well. */
    alsoInChannel?: boolean;
    body: unknown[];
    bodyText: string;
    createdAt: number;
    /** It will not be sent: refused, or its chat left the device. The text stays. */
    failed: boolean;
    /** They go to the server first, one by one, and only then the message. */
    attachments?: Attachment[];
    /** Why it failed, if that was a file. */
    problem?: SendProblem;
    /** The AI app's draft its text came from. */
    draftId?: string;
}

/** What just changed on the device, so an open screen reads only that again. */
export type StoreChange =
    | { kind: "messages"; ids: string[] }
    /** Any message of the chat may have changed. */
    | { kind: "chat"; channelId: string }
    /** The chat's copy is gone, because the person is no longer in it. */
    | { kind: "forgotten"; channelId: string }
    | { kind: "unsent" }
    /** An unsent message became this one. */
    | { kind: "confirmed"; id: string; correlationId: string };

/** Where something is in a timeline. */
export type Place = Pick<Message, "tsSent" | "id">;

/** The order of a timeline. Two messages can have the same time. */
export const isOlder = (a: Place, b: Place): boolean =>
    a.tsSent < b.tsSent || (a.tsSent === b.tsSent && a.id < b.id);

/** Where messages are kept on the device. */
export interface ChatStore {
    channels(): Promise<string[]>;
    cursor(channelId: string, timeline: Timeline): Promise<string | null>;
    /** One catch-up answer, applied all or nothing. */
    applyDelta(channelId: string, timeline: Timeline, delta: Delta): Promise<void>;
    /** A message sent live. An older copy never replaces a newer one. */
    save(message: Message): Promise<void>;
    messages(channelId: string): Promise<Message[]>;
    /** As `RoomStore.page`. */
    page: RoomStore["page"];
    /** Messages deleted for good. */
    remove(ids: string[]): Promise<void>;
    /** New values for some fields of a stored message, if it is stored. */
    patch(id: string, fields: Record<string, unknown>): Promise<void>;
    /** One reaction added or taken back, if the message is stored. */
    react(id: string, change: ReactionChange): Promise<void>;
    /** The chat's copy leaves the device. What was not sent stays, marked failed. */
    forget(channelId: string): Promise<void>;
    addUnsent(unsent: Unsent): Promise<void>;
    unsent(): Promise<Unsent[]>;
    /** The server has it: the message takes the place of the unsent one, in one step. */
    confirm(message: Message, correlationId: string): Promise<void>;
    /**
     * The person does not want to send it after all. `always` is for a failed one: any other can be
     * on its way as soon as its files are on the server, and then it stays.
     */
    removeUnsent(correlationId: string, always?: boolean): Promise<void>;
    failUnsent(correlationId: string, problem?: SendProblem): Promise<void>;
    /** One of its files is on the server. */
    fileUploaded(correlationId: string, fileId: string, url: string): Promise<void>;
    /** A failed one waits to be sent again. */
    retryUnsent(correlationId: string): Promise<void>;
    /** One remembered value, such as when something was last fetched. */
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

/** Who answered a message last, newest first, and when. How many is on the message itself. */
export interface ThreadSummary {
    people: string[];
    last: string;
}

/** What an open chat reads. */
export interface RoomStore {
    cursor(channelId: string, timeline: Timeline): Promise<string | null>;
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
    /**
     * The main timeline without deleted messages, newest first, before a message or from the end.
     * Only the part that is known to have no gap: a reply also sent to the chat can be on the
     * device although the messages around it are not.
     */
    page(channelId: string, before: Place | null, limit: number): Promise<Message[]>;
    /**
     * A message of that part with up to so many on each side of it, newest first. Null when it is
     * not there.
     */
    around(channelId: string, id: string, newer: number, older: number): Promise<Message[] | null>;
    /** The ones that come right after a place in that part, newest first. */
    newer(channelId: string, after: Place, limit: number): Promise<Message[]>;
    byIds(ids: string[]): Promise<Message[]>;
    /**
     * Messages as the server gave them, all or nothing. An older copy never replaces a newer one.
     * They are not part of the timeline without a gap by this.
     */
    saveAll(messages: Message[]): Promise<void>;
    /** The message before which the server has to be asked. `end`: there is nothing older. */
    oldest(channelId: string): Promise<{ id: string | null; end: boolean }>;
    /** An answer about what comes before that message. False when it no longer fits the copy. */
    addOlder(
        channelId: string,
        before: string,
        messages: Message[],
        end: boolean
    ): Promise<boolean>;
    unsent(): Promise<Unsent[]>;
    /** By the message that was answered. Only from the replies on the device. */
    threads(rootIds: string[]): Promise<Record<string, ThreadSummary>>;
    onChange(listener: (change: StoreChange) => void): () => void;
}
