/** Taking a chat out of one's list, which can be undone, and leaving it, which asks first. */
import { router } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";

import { rowLeaves } from "@/components/moving-list";
import { offerUndo } from "@/components/undo";
import { useDataState } from "@/features/data/data";
import { useTell } from "@/features/flags/use-flags";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { leaving } from "@shared/chat-members";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";

type Leaving = Exclude<ReturnType<typeof leaving>, "owner" | null>;

/** Back to the list it was opened from: the chat is not under this page any more. */
const toList = () => {
    if (router.canDismiss()) router.dismissAll();
};

export function useLeaving() {
    const t = useMessages();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const tell = useTell();
    const [busy, setBusy] = useState(false);
    const asking = useRef(false);

    const leave = useCallback(
        (chat: { id: string; kind: number }, how: Leaving) => {
            if (!data || asking.current) return;
            const words = t.chatPage.leave;
            const go = async () => {
                asking.current = true;
                setBusy(true);
                const outcome = await data.chatMembers.leave(chat).catch(() => "refused" as const);
                asking.current = false;
                setBusy(false);
                if (outcome === "done") toList();
                else tell(outcome);
            };
            Alert.alert(
                chat.kind === ChatKind.group ? words.groupTitle : words.chatTitle,
                words[how],
                [
                    { text: t.chat.cancel, style: "cancel" },
                    { text: words.confirm, style: "destructive", onPress: () => void go() },
                ]
            );
        },
        [data, t, tell]
    );

    const remove = useCallback(
        (id: string, name: string) => {
            if (!data) return;
            const { chats } = data;
            haptics.selection();
            rowLeaves();
            const done = chats.hide(id);
            toList();
            offerUndo(format(t.chatPage.remove.done, { name }), () => {
                rowLeaves();
                // Not before the server has taken it out.
                void done
                    .then((outcome) => (outcome === "done" ? chats.unhide(id) : "done"))
                    .then(tell, () => tell("refused"));
            });
            void done.then(tell, () => tell("refused"));
        },
        [data, t, tell]
    );

    return { busy, leave, remove };
}
