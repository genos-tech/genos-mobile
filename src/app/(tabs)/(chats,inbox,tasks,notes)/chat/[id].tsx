import { useLocalSearchParams } from "expo-router";

import { ChatScreen } from "@/features/chat/chat-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chat");

export default function Chat() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <ChatScreen key={id} id={id} onReady={onReady} />;
}
