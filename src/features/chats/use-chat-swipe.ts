/** What a swipe of a chat does: read it or mark it unread, mute it, pin it. */
import { useCallback } from "react";

import { rowLeaves } from "@/components/moving-list";
import type { RowAction } from "@/components/swipe";
import { useDataState } from "@/features/data/data";
import { useTell } from "@/features/flags/use-flags";
import type { Messages } from "@/i18n";
import type { Chat } from "@shared/chats";

export type ChatAct = "read" | "unread" | "mute" | "unmute" | "pin" | "unpin";

export function useChatAct(): (
    chat: Pick<Chat, "id" | "kind"> &
        Partial<Pick<Chat, "latestMessage" | "markedUnread" | "unreadCount">>,
    act: ChatAct,
    name: string
) => void {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const tell = useTell();
    return useCallback(
        (chat, act, name) => {
            if (!data) return;
            const { chats, reads } = data;
            if (act === "read") {
                const newest = chat.latestMessage;
                if (!newest) return;
                // Also without a connection: it waits on the device until the server has it.
                rowLeaves();
                reads?.seen(newest);
                void chats.read(chat.id, newest.id);
                // The mark is only the server's to take off. Without a connection what was read is
                // still read, so only a chat with nothing else says that nothing changed.
                if (chat.markedUnread) {
                    void chats.unread(chat.id, false).then((outcome) => {
                        if (outcome !== "offline" || !chat.unreadCount) tell(outcome);
                    });
                }
                return;
            }
            if (act === "unread") {
                void chats.unread(chat.id, true).then(tell);
                return;
            }
            const done =
                act === "pin" || act === "unpin"
                    ? chats.pin(chat.id, act === "pin")
                    : chats.mute(chat, name, act === "mute");
            void done.then(tell, () => tell("refused"));
        },
        [data, tell]
    );
}

export function chatSwipe(
    t: Messages,
    {
        unread,
        canUnread,
        muted,
        pinned,
    }: { unread: boolean; canUnread: boolean; muted: boolean; pinned: boolean },
    act: (what: ChatAct) => void
): { leading: RowAction[]; trailing: RowAction[] } {
    const action = (
        key: ChatAct,
        icon: RowAction["icon"],
        color: RowAction["color"]
    ): RowAction => ({ key, title: t.swipe[key], icon, color, run: () => act(key) });
    return {
        leading: unread
            ? [action("read", "checkmark.message", "accentText")]
            : canUnread
              ? [action("unread", "message.badge", "accentText")]
              : [],
        trailing: [
            muted
                ? action("unmute", "speaker.wave.2", "textSecondary")
                : action("mute", "speaker.slash", "textSecondary"),
            pinned ? action("unpin", "pin.slash", "info") : action("pin", "pin", "info"),
        ],
    };
}
