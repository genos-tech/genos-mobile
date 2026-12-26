import { useLocalSearchParams } from "expo-router";

import { ChatScreen } from "@/features/chat/chat-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chat");

export default function Chat() {
    const { id, messageId, threadId } = useLocalSearchParams<{
        id: string;
        messageId?: string;
        threadId?: string;
    }>();
    // A link of the website counts its messages in another way, and one in a thread is not here.
    const at = messageId && !threadId && !/^\d+$/.test(messageId) ? messageId : undefined;
    return <ChatScreen key={`${id}/${at ?? ""}`} id={id} messageId={at} onReady={onReady} />;
}
