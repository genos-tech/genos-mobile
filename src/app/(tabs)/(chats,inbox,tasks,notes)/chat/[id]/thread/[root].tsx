import { useLocalSearchParams } from "expo-router";

import { ThreadScreen } from "@/features/chat/thread-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("thread");

export default function Thread() {
    const { id, root, messageId } = useLocalSearchParams<{
        id: string;
        root: string;
        messageId?: string;
    }>();
    return (
        <ThreadScreen
            key={`${root}/${messageId ?? ""}`}
            chatId={id}
            rootId={root}
            messageId={messageId}
            onReady={onReady}
        />
    );
}
