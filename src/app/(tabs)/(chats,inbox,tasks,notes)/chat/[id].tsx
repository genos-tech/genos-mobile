import { useLocalSearchParams } from "expo-router";

import { ChatScreen } from "@/features/chat/chat-screen";
import { LinkedMessage } from "@/features/links/linked-message";
import { markScreenOpened } from "@/platform/simulator-check";
import { isNumber } from "@shared/linked";

const onReady = () => markScreenOpened("chat");

export default function Chat() {
    const { id, messageId, threadId } = useLocalSearchParams<{
        id: string;
        messageId?: string;
        threadId?: string;
    }>();
    // A link of the website into a thread, or one that counts its message in its own way.
    if (threadId || isNumber(messageId)) {
        return <LinkedMessage id={id} threadId={threadId} messageId={messageId} />;
    }
    return (
        <ChatScreen
            key={`${id}/${messageId ?? ""}`}
            id={id}
            messageId={messageId}
            onReady={onReady}
        />
    );
}
