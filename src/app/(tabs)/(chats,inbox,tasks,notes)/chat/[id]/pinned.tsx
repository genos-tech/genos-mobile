import { useLocalSearchParams } from "expo-router";

import { PinnedScreen } from "@/features/chat-page/pinned-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("chat-pinned");

export default function Pinned() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <PinnedScreen key={id} id={id} onReady={onReady} />;
}
