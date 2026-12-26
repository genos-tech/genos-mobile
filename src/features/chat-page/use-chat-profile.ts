import { useCallback, useEffect, useState } from "react";

import { useChat, useChats } from "@/features/chats/use-chats";
import { retryData, useDataState } from "@/features/data/data";
import { log } from "@/platform/log";
import type { ChatProfile, ChatProfileAnswer } from "@shared/chat-profile";

interface Read {
    /** Null while nothing was read. */
    answer: ChatProfileAnswer | null;
    /** The server was asked and could not be reached: what is shown is what was kept. */
    failed: boolean;
}

/** What is kept at once, then what the server says, and again whenever the chat changes. */
export function useChatProfile(id: string, wanted = true) {
    const state = useDataState();
    const profiles = wanted && state.status === "ready" ? state.data.chatProfiles : null;
    const [read, setRead] = useState<Read>({ answer: null, failed: false });
    const [attempt, setAttempt] = useState(0);
    useEffect(
        () =>
            profiles?.onChange((channelId, answer) => {
                if (channelId !== id && channelId !== null) return;
                if (answer) setRead({ answer, failed: false });
                else setAttempt((n) => n + 1);
            }),
        [profiles, id]
    );
    useEffect(() => {
        if (!profiles) return;
        let over = false;
        const show = (answer: ChatProfileAnswer | null, failed: boolean) => {
            if (!over) setRead((was) => ({ answer: answer ?? was.answer, failed }));
        };
        void (async () => {
            const kept = await profiles.kept(id).catch(() => null);
            if (kept) show(kept, false);
            try {
                show(await profiles.load(id), false);
            } catch (error) {
                log.warn("chat.profile_failed", { name: (error as Error).name });
                show(null, true);
            }
        })();
        return () => void (over = true);
    }, [profiles, id, attempt]);
    const retry = useCallback(() => {
        if (!profiles) return retryData();
        setRead((was) => ({ ...was, failed: false }));
        setAttempt((n) => n + 1);
    }, [profiles]);
    return { ...read, failed: read.failed || state.status === "failed", retry };
}

/**
 * What is known of a chat that is not in the list: one that is archived, or that was taken out of
 * it. Null for any other, and while it is not known.
 */
export function useUnlisted(id: string): ChatProfile | null {
    const chat = useChat(id);
    const { list } = useChats();
    const { answer } = useChatProfile(id, chat === null && list?.status === "ready");
    return !chat && answer !== "gone" ? answer : null;
}

/** After how many days the person's plan hides messages of a chat; null when it hides none. */
export function useHiddenAfter(id: string, wanted = true): number | null {
    const state = useDataState();
    const profiles = wanted && state.status === "ready" ? state.data.chatProfiles : null;
    const [days, setDays] = useState<number | null>(null);
    useEffect(() => {
        if (!profiles) return;
        let over = false;
        profiles.hiddenAfter(id).then(
            (value) => {
                if (!over) setDays(value);
            },
            () => {}
        );
        return () => void (over = true);
    }, [profiles, id]);
    return wanted ? days : null;
}
