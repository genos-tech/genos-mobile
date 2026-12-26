import { useLocalSearchParams } from "expo-router";

import { ChatProfileScreen } from "@/features/chat-page/profile-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chat-profile");

export default function ChatProfile() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <ChatProfileScreen key={id} id={id} onReady={onReady} />;
}
