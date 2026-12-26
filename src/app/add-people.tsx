import { useLocalSearchParams } from "expo-router";

import { AddPeopleScreen } from "@/features/chat-page/add-people-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("add-people");

export default function AddPeople() {
    const { chat } = useLocalSearchParams<{ chat: string }>();
    return <AddPeopleScreen id={chat} onReady={onReady} />;
}
