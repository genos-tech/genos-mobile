import { useLocalSearchParams } from "expo-router";

import { DeleteGroupScreen } from "@/features/chat-page/delete-group-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("delete-group");

export default function DeleteGroup() {
    const { chat } = useLocalSearchParams<{ chat: string }>();
    return <DeleteGroupScreen id={chat} onReady={onReady} />;
}
