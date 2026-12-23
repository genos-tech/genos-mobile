import { TabRoot } from "@/features/navigation/tab-root";
import { useScreenOpened } from "@/features/navigation/use-screen-opened";
import { WebPartCheck } from "@/features/web-check/web-part-check";

export default function Chats() {
    useScreenOpened("chats");
    return (
        <>
            <TabRoot />
            <WebPartCheck />
        </>
    );
}
