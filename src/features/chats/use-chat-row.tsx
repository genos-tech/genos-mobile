/** One chat as the list of chats draws it. The search draws it the same way. */
import { useRouter } from "expo-router";
import { useCallback } from "react";

import { useAppDrafts } from "@/features/chat/use-app-draft";
import { useDataState } from "@/features/data/data";
import { useHuddleSizes } from "@/features/huddle/huddle";
import { openPeek } from "@/features/peek/peek";
import { useSessionState } from "@/features/session/session";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { partnerId } from "@shared/chat-row";
import type { Chat, ChatList } from "@shared/chats";

import { ChatListRow } from "./chat-row";
import { useChatAct } from "./use-chat-swipe";
import { useGroupTags } from "./use-group-tags";
import { useOnline } from "./use-chats";

/** `swiped`: the one whose actions the simulator job takes a picture of. */
export function useChatRow(list: ChatList | null, swiped?: string) {
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";

    const open = useCallback((id: string) => router.push(`/chat/${id}`), [router]);
    const peek = useCallback(
        (id: string) => openPeek(router, { peek: { kind: "chat", id }, open: () => open(id) }),
        [router, open]
    );
    const act = useChatAct();
    const drafts = list?.drafts;
    const data = useDataState();
    const appDrafts = useAppDrafts(data.status === "ready" ? data.data.appDrafts : undefined);
    const pinned = list?.pinned;
    const muted = list?.muted;
    const online = useOnline();
    const huddles = useHuddleSizes();
    const groupTags = useGroupTags();
    const renderChat = useCallback(
        (item: Chat) => {
            const partner = partnerId(item);
            const fromApp = appDrafts?.get(item.id);
            return (
                <ChatListRow
                    chat={item}
                    draft={drafts?.[item.id]}
                    appDraft={fromApp?.state === "discarded" ? undefined : fromApp?.draft}
                    userId={userId}
                    times={times}
                    now={now}
                    pinned={pinned?.has(item.id)}
                    muted={muted?.has(item.id)}
                    online={partner !== null && online.has(partner)}
                    huddle={huddles.get(item.id)}
                    tags={groupTags[item.id]}
                    onOpen={open}
                    onPeek={peek}
                    onAct={act}
                    testPress={item.id === swiped ? "chat-swipe" : undefined}
                />
            );
        },
        [
            drafts,
            appDrafts,
            pinned,
            muted,
            online,
            huddles,
            groupTags,
            userId,
            times,
            now,
            open,
            peek,
            act,
            swiped,
        ]
    );
    return { renderChat, peek };
}
