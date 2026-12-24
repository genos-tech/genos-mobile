import { TabRoot } from "@/features/navigation/tab-root";
import { WebPartCheck } from "@/features/web-check/web-part-check";
import { markScreenOpened } from "@/platform/simulator-check";

export default function Chats() {
    return (
        <>
            <TabRoot onLayout={() => markScreenOpened("chats")} />
            <WebPartCheck />
        </>
    );
}
