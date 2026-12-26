import { ChatListScreen } from "@/features/chats/chat-list-screen";
import { TabToolbar } from "@/features/navigation/tab-root";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chats");

export default function Chats() {
    return (
        <>
            <TabToolbar search="chats" compose />
            <ChatListScreen onReady={onReady} />
        </>
    );
}
