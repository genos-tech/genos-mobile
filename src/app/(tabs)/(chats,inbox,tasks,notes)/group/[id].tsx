import { useLocalSearchParams } from "expo-router";

import { GroupScreen } from "@/features/people/group-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("mention-group");

export default function MentionGroup() {
    const { id, name = "" } = useLocalSearchParams<{ id: string; name?: string }>();
    return <GroupScreen key={id} id={id} name={name} onReady={onReady} />;
}
