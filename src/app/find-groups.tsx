import { FindGroupsScreen } from "@/features/chats/find-groups-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("find-groups");

export default function FindGroups() {
    return <FindGroupsScreen onReady={onReady} />;
}
