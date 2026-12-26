/**
 * Answers typed in a notification (`modules/genos-push`). The native part sends them, as the app
 * may be closed. What did not reach the server waits on the phone for the app.
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

/** What the button is called, and what is said when an answer did not get through. */
export interface ReplyWords {
    reply: string;
    send: string;
    placeholder: string;
    /** The same for what becomes a comment on a task. */
    commentPlaceholder: string;
    notSentTitle: string;
    notSentBody: string;
}

export interface WaitingReply {
    /** The id its message or comment has, or will have. */
    id: string;
    /** Where it goes: a chat, or else a task. */
    chat?: string;
    /** The first message of the thread it goes into. */
    thread?: string;
    /** The task it is a comment on. */
    task?: string;
    team?: string;
    text: string;
    at: number;
}

interface Native {
    isBuilt(): boolean;
    setReply(settings: ReplyWords & { server: string }): void;
    replies(): Promise<WaitingReply[]>;
    takeReply(id: string): Promise<void>;
    sendReply(id: string): Promise<void>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosPush") : null;
const built = native?.isBuilt() === true ? native : null;

export const pushReplies = {
    /** From now on a notification that can be answered has a Reply, until the sign-out. */
    offer: (server: string, words: ReplyWords) => built?.setReply({ ...words, server }),
    waiting: async (): Promise<WaitingReply[]> => (await built?.replies()) ?? [],
    /** The app has it now. */
    take: async (id: string) => built?.takeReply(id),
    /** What the notification that one was not sent is called (`PushReplyHost.swift`). */
    notice: (id: string) => `genos.reply.${id}`,
    /** Tries once more, without the app's own queue. */
    send: async (id: string) => built?.sendReply(id),
};
