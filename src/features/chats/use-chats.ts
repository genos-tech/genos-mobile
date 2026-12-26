import { useCallback, useSyncExternalStore } from "react";

import { type DataState, retryData, useDataState } from "@/features/data/data";
import type { ChatList, Chats } from "@shared/chats";

const never = () => () => {};
const NOBODY: ReadonlySet<string> = new Set();

const chatsOf = (state: DataState): Chats | null =>
    state.status === "ready" ? state.data.chats : null;

/** One value of the chat list. The component is drawn again only when that value changes. */
function useChatList<T>(select: (list: ChatList) => T): T | null {
    const chats = chatsOf(useDataState());
    return useSyncExternalStore(chats?.subscribe ?? never, () =>
        chats ? select(chats.get()) : null
    );
}

export function useChats() {
    const state = useDataState();
    const chats = chatsOf(state);
    const list = useChatList((value) => value);
    return {
        list,
        failed: state.status === "failed" || list?.status === "failed",
        refresh: useCallback(async () => chats?.refresh(), [chats]),
        /** After a failure: of the list, or of everything kept on the device. */
        retry: useCallback(() => (chats ? void chats.retry() : retryData()), [chats]),
    };
}

/** One chat's row, or null when the list does not have it. */
export const useChat = (id: string) =>
    useChatList((list) => list.chats.find((chat) => chat.id === id) ?? null);

/** When the device's copy was last right, or null while connected. */
export const useOfflineSince = () => useChatList((list) => (list.offline ? list.asOf : null));

/** Whether there has been no connection for a while. */
export const useIsOffline = (): boolean => useChatList((list) => list.offline) ?? false;

/** What was typed in a chat and not sent. */
export const useDraft = (id: string): string => useChatList((list) => list.drafts[id]) ?? "";

/** Who is online, as far as this phone has heard. Without a connection, nobody is known to be. */
export function useOnline(): ReadonlySet<string> {
    const state = useDataState();
    const presence = state.status === "ready" ? state.data.presence : null;
    const offline = useIsOffline();
    const heard = useSyncExternalStore(
        presence?.subscribe ?? never,
        () => presence?.get() ?? NOBODY
    );
    return offline ? NOBODY : heard;
}

/** When the server last answered the chat list, or when the connection was lost after that. */
export const useChatsAsOf = (): number | null => useChatList((list) => list.asOf) ?? null;

/** How many chats have something new, for the tab. */
export const useUnreadChats = (): number =>
    useChatList((list) => list.chats.filter((chat) => chat.unreadCount > 0).length) ?? 0;
