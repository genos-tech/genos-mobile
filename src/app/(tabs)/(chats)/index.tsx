import { TabRoot } from "@/features/navigation/tab-root";
import { markScreenOpened } from "@/platform/simulator-check";

export default function Chats() {
    return <TabRoot onLayout={() => markScreenOpened("chats")} />;
}
