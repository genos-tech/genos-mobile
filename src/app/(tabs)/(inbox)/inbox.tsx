import { InboxScreen } from "@/features/inbox/inbox-screen";
import { TabToolbar } from "@/features/navigation/tab-root";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("inbox");

export default function Inbox() {
    return (
        <>
            <TabToolbar />
            <InboxScreen onReady={onReady} />
        </>
    );
}
