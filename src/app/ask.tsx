import { useLocalSearchParams } from "expo-router";

import { AskScreen } from "@/features/ask/ask-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("ask");

export default function Ask() {
    const { session } = useLocalSearchParams<{ session?: string }>();
    return <AskScreen onReady={onReady} session={session} />;
}
