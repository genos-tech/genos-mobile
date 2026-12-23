import { TabRoot } from "@/features/navigation/tab-root";
import { useScreenOpened } from "@/features/navigation/use-screen-opened";

export default function Chats() {
    useScreenOpened("chats");
    return <TabRoot />;
}
