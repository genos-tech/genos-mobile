import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";

import { DescriptionScreen } from "@/features/tasks/description-screen";
import { markScreenOpened } from "@/platform/simulator-check";

export default function Description() {
    const { id, projectId } = useLocalSearchParams<{ id: string; projectId?: string }>();
    useEffect(() => markScreenOpened("description"), []);
    return <DescriptionScreen id={id} projectId={Number(projectId)} />;
}
