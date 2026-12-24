import { useLocalSearchParams } from "expo-router";

import { ProjectScreen } from "@/features/tasks/project-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("project");

export default function Project() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <ProjectScreen key={id} id={Number(id)} onReady={onReady} />;
}
