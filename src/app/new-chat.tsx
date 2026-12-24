import { NewChatScreen } from "@/features/chats/new-chat-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("new-chat");

export default function NewChat() {
    return <NewChatScreen onReady={onReady} />;
}
