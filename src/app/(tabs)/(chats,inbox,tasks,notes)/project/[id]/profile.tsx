import { useLocalSearchParams } from "expo-router";

import { ProjectProfileScreen } from "@/features/projects/profile-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("project-profile");

export default function ProjectProfile() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <ProjectProfileScreen key={id} id={Number(id)} onReady={onReady} />;
}
