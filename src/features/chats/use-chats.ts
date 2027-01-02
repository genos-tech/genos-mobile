import { useCallback, useMemo, useSyncExternalStore } from "react";

import { type DataState, retryData, useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useBlockedIds } from "@/features/safety/use-safety";
import { quieted } from "@shared/chat-row";
import { type ChatList, type Chats, isUnread } from "@shared/chats";
import { withSelf } from "@shared/presence";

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

const heardBy = (state: DataState) => (state.status === "ready" ? state.data.presence : null);

/** One's own choice to appear offline, made here or on the web. */
function useAppearsOffline(me: string): boolean {
    const state = useDataState();
    const people = state.status === "ready" ? state.data.profilePictures : null;
    return useSyncExternalStore(
        people?.subscribe ?? never,
        () => !!people?.person(me)?.offlineForced
    );
}

/**
 * Who is online, as far as this phone has heard, and oneself while connected. Without a
 * connection, nobody is known to be.
 */
export function useOnline(): ReadonlySet<string> {
    const presence = heardBy(useDataState());
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const hidden = useAppearsOffline(me);
    const offline = useIsOffline();
    const heard = useSyncExternalStore(
        presence?.subscribe ?? never,
        () => presence?.get() ?? NOBODY
    );
    const all = useMemo(() => withSelf(heard, me, hidden), [heard, me, hidden]);
    return offline || !presence ? NOBODY : all;
}

/** Whether somebody who is not among those online can be said to be offline. */
export function useKnowsOffline(): boolean {
    const presence = heardBy(useDataState());
    const offline = useIsOffline();
    const settled = useSyncExternalStore(
        presence?.subscribe ?? never,
        () => presence?.settled() ?? false
    );
    return !offline && settled;
}

/** When the server last answered the chat list, or when the connection was lost after that. */
export const useChatsAsOf = (): number | null => useChatList((list) => list.asOf) ?? null;

/** How many chats have something new, for the tab. */
export function useUnreadChats(): number {
    const blocked = useBlockedIds();
    const count = useChatList(
        (list) => list.chats.filter((chat) => isUnread(quieted(chat, blocked))).length
    );
    return count ?? 0;
}
