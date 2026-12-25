import { useLocalSearchParams } from "expo-router";

import { RemindScreen } from "@/features/flags/remind-screen";

export default function Remind() {
    const { messageId } = useLocalSearchParams<{ messageId: string }>();
    return <RemindScreen messageId={messageId} />;
}
