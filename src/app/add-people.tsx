import { useLocalSearchParams } from "expo-router";

import { AddPeopleScreen } from "@/features/chat-page/add-people-screen";
import { AddToProjectScreen } from "@/features/projects/add-people-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("add-people");

export default function AddPeople() {
    const { chat, project } = useLocalSearchParams<{ chat?: string; project?: string }>();
    if (project) return <AddToProjectScreen id={Number(project)} onReady={onReady} />;
    return <AddPeopleScreen id={chat ?? ""} onReady={onReady} />;
}
