import { ChatListScreen } from "@/features/chats/chat-list-screen";
import { TabToolbar } from "@/features/navigation/tab-root";
import { WebPartCheck } from "@/features/web-check/web-part-check";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chats");

export default function Chats() {
    return (
        <>
            <TabToolbar />
            <ChatListScreen onReady={onReady} />
            <WebPartCheck />
        </>
    );
}
