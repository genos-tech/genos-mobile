import { InboxTab } from "@/features/agent-work/inbox-tab";
import { TabToolbar } from "@/features/navigation/tab-root";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("inbox");
const onAgentsReady = () => markScreenOpened("agents");

export default function Inbox() {
    return (
        <>
            <TabToolbar search="all" />
            <InboxTab onReady={onReady} onAgentsReady={onAgentsReady} />
        </>
    );
}
