import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useState } from "react";

import { useDataState } from "@/features/data/data";
import { useTestPress } from "@/platform/test-press";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce, noticeMs } from "@/platform/screen-reader";
import { messageLink } from "@shared/links";
import type { Message } from "@shared/messages";

/**
 * Copies the website's address of a message. `inThread`: it is read in its thread, so the address
 * leads there. `copied` says so for a few seconds.
 */
export function useCopyLink(inThread: boolean): {
    copied: string | null;
    copyLink: (message: Message) => Promise<void>;
} {
    const t = useMessages();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    /** A number, so that a second copy starts its seconds again. */
    const [times, setTimes] = useState(0);
    const [shown, setShown] = useState(false);
    useEffect(() => {
        if (!times) return;
        const timer = setTimeout(() => setShown(false), noticeMs());
        return () => clearTimeout(timer);
    }, [times]);

    const copyLink = useCallback(
        async (message: Message) => {
            if (!data) return;
            const chat = data.chats.get().chats.find(({ id }) => id === message.channelId) ?? null;
            let thread: Partial<Message> | null = null;
            if (inThread) {
                const rootId = message.isThreadReply ? String(message.threadRootId) : null;
                thread = rootId ? ((await data.store.byIds([rootId]))[0] ?? {}) : message;
            }
            await Clipboard.setStringAsync(messageLink(message, chat, thread));
            haptics.success();
            announce(t.tasks.copied);
            setShown(true);
            setTimes((count) => count + 1);
        },
        [data, inThread, t]
    );
    // Probe only.
    useTestPress(
        "link-copied",
        data && !inThread
            ? async () => {
                  const [newest] = await data.store.page("test-chat-2", null, 1);
                  if (newest) await copyLink(newest);
              }
            : null
    );
    return { copied: shown ? t.tasks.copied : null, copyLink };
}
