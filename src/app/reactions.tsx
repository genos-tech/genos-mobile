import { useLocalSearchParams } from "expo-router";

import { WhoScreen } from "@/features/emoji/who-screen";

export default function Reactions() {
    const { messageId, emoji } = useLocalSearchParams<{ messageId: string; emoji?: string }>();
    return <WhoScreen messageId={messageId} emoji={emoji} />;
}
