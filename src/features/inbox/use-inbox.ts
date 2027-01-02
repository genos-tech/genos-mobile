import { useCallback, useMemo, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { type DataState, useDataState } from "@/features/data/data";
import { openTarget } from "@/features/links/open-target";
import { useMessages } from "@/i18n";
import { noticeMs } from "@/platform/screen-reader";
import { haptics } from "@/platform/haptics";
import { chatName } from "@shared/chat-row";
import { type Chat, ChatKind } from "@shared/chats";
import type { Inbox, InboxState } from "@shared/inbox";
import type { ChatNames } from "@shared/inbox-row";

import type { RequestActions } from "./request-card";

const never = () => () => {};
const NO_CHATS: Chat[] = [];

const inboxOf = (state: DataState): Inbox | null =>
    state.status === "ready" ? state.data.inbox : null;

/** The inbox itself, what it shows, and whether the device's copy could not be opened. */
export function useInbox(): { inbox: Inbox | null; state: InboxState | null; failed: boolean } {
    const data = useDataState();
    const inbox = inboxOf(data);
    const state = useSyncExternalStore(inbox?.subscribe ?? never, () => inbox?.get() ?? null);
    return { inbox, state, failed: data.status === "failed" || state?.status === "failed" };
}

/** What waits for the person, for the tab. */
export function useInboxCount(): number {
    const inbox = inboxOf(useDataState());
    return useSyncExternalStore(inbox?.subscribe ?? never, () => {
        const state = inbox?.get();
        return state ? state.open + state.unread : 0;
    });
}

/** When the server last answered the inbox, or when the connection was lost after that. */
export function useInboxAsOf(): number | null {
    const inbox = inboxOf(useDataState());
    return useSyncExternalStore(inbox?.subscribe ?? never, () => inbox?.get().asOf ?? null);
}

/** What the person's chats are called. */
export function useChatNames(userId: string): ChatNames {
    const data = useDataState();
    const chats = data.status === "ready" ? data.data.chats : null;
    const list = useSyncExternalStore(
        chats?.subscribe ?? never,
        () => chats?.get().chats ?? NO_CHATS
    );
    const words = useMessages().chats.row;
    // The list is a new one with every message. Only another name draws the rows again.
    const names = JSON.stringify(
        list.map((chat) => [
            chat.id,
            chat.kind === ChatKind.direct ? null : chatName(chat, userId, words),
            chat.kind === ChatKind.project ? (chat.projectId ?? null) : null,
        ])
    );
    return useMemo(() => {
        const rows = JSON.parse(names) as [string, string | null, number | null][];
        const byId = new Map(rows.map(([id, name]) => [id, name]));
        return {
            name: (id) => byId.get(id) ?? null,
            ofProject: (project) => rows.find(([, , of]) => of === project)?.[0] ?? null,
        };
    }, [names]);
}

/** The device could not keep it, so nothing was done. */
export function useNotKept(): () => void {
    const { title, body } = useMessages().inbox.notKept;
    return useCallback(() => Alert.alert(title, body), [title, body]);
}

/** An answer is sent a moment after its "Undo" has gone. */
const SEND_AFTER_UNDO_MS = 500;

/** What the card of a request can do. */
export function useRequestActions(inbox: Inbox | null): RequestActions {
    const notKept = useNotKept();
    return useMemo<RequestActions>(
        () => ({
            open: openTarget,
            answer: (key, answer) => {
                haptics.selection();
                inbox?.answer(key, answer, noticeMs() + SEND_AFTER_UNDO_MS).catch(notKept);
            },
            takeBack: (key) => {
                haptics.selection();
                inbox?.takeAnswerBack(key).catch(notKept);
            },
            decide: (key, verdict) => {
                haptics.selection();
                inbox?.decide(key, verdict).catch(notKept);
            },
            type: (key, text) => void inbox?.saveDraft(key, text),
        }),
        [inbox, notKept]
    );
}
