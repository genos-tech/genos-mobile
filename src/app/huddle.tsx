import { useLocalSearchParams } from "expo-router";

import { StartScreen } from "@/features/huddle/start-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("huddle");

export default function Huddle() {
    const { chat, join } = useLocalSearchParams<{ chat?: string; join?: string }>();
    return <StartScreen channelId={chat ?? ""} join={join === "1"} onReady={onReady} />;
}
