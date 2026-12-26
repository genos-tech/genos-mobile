import { useLocalSearchParams } from "expo-router";

import { WhoScreen } from "@/features/emoji/who-screen";

export default function Reactions() {
    const { messageId, taskId, commentId, emoji } = useLocalSearchParams<{
        messageId?: string;
        taskId?: string;
        commentId?: string;
        emoji?: string;
    }>();
    const of = taskId ? { taskId, commentId: Number(commentId) } : { messageId: messageId ?? "" };
    return <WhoScreen of={of} emoji={emoji} />;
}
