/**
 * A link of the website that counts its message in its own way: the ids are looked up, and the
 * chat or the thread takes this screen's place.
 */
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { ChatSkeleton } from "@/features/chat/chat-skeleton";
import { useChat } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { markScreenOpened } from "@/platform/simulator-check";
import { chatName } from "@shared/chat-row";

export function LinkedMessage({
    id,
    threadId,
    messageId,
}: {
    id: string;
    threadId?: string;
    messageId?: string;
}) {
    const t = useMessages();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const chat = useChat(id);
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const [outcome, setOutcome] = useState<"looking" | "gone" | "failed">("looking");
    const [tries, setTries] = useState(0);
    useEffect(() => {
        if (!data) return;
        let here = true;
        data.linked(id, { threadId, messageId }).then(
            (place) => {
                if (!here) return;
                if (!place) return setOutcome("gone");
                const at = place.messageId ? `?messageId=${place.messageId}` : "";
                const thread = place.rootId ? `/thread/${place.rootId}` : "";
                router.replace(`/chat/${id}${thread}${at}`);
            },
            (error: unknown) => {
                log.warn("link.lookup_failed", { name: (error as Error).name });
                if (here) setOutcome("failed");
            }
        );
        return () => {
            here = false;
        };
    }, [data, id, threadId, messageId, tries]);

    // Probe only.
    useEffect(() => {
        if (outcome !== "looking") setTimeout(() => markScreenOpened("link-gone"), 1500);
    }, [outcome]);

    const words = outcome === "failed" ? t.chat.target.failed : null;
    const retry = () => {
        setOutcome("looking");
        setTries((count) => count + 1);
    };
    return (
        <View style={{ flex: 1 }}>
            <Stack.Screen
                options={{ title: chat ? chatName(chat, userId, t.chats.row) : t.detail.chat }}
            />
            {outcome === "looking" ? (
                <ChatSkeleton />
            ) : (
                <MessageView
                    icon="exclamationmark.circle"
                    title={words ? words.title : t.chat.target.missing}
                    body={words?.body}
                >
                    {words ? (
                        <Button variant="primary" title={t.error.retry} onPress={retry} />
                    ) : null}
                    <Button
                        title={t.chat.target.newest}
                        onPress={() => router.replace(`/chat/${id}`)}
                    />
                </MessageView>
            )}
        </View>
    );
}
