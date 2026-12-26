import { useLocalSearchParams } from "expo-router";

import { EditProjectScreen } from "@/features/projects/edit-project-screen";

export default function EditProject() {
    const { project } = useLocalSearchParams<{ project: string }>();
    return <EditProjectScreen id={Number(project)} />;
}
