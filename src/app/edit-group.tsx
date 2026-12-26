import { useLocalSearchParams } from "expo-router";

import { EditGroupScreen } from "@/features/chat-page/edit-group-screen";

export default function EditGroup() {
    const { chat } = useLocalSearchParams<{ chat: string }>();
    return <EditGroupScreen id={chat} />;
}
