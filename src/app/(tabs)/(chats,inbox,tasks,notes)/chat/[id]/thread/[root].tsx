import { useLocalSearchParams } from "expo-router";

import { ThreadScreen } from "@/features/chat/thread-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("thread");

export default function Thread() {
    const { id, root } = useLocalSearchParams<{ id: string; root: string }>();
    return <ThreadScreen key={root} chatId={id} rootId={root} onReady={onReady} />;
}
