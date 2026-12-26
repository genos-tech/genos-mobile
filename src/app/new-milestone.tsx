import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { NewMilestoneScreen } from "@/features/tasks/new-milestone-screen";

export default function NewMilestone() {
    const { project, sprint } = useLocalSearchParams<{ project: string; sprint?: string }>();
    return (
        <>
            <SheetClose />
            <NewMilestoneScreen projectId={Number(project)} sprintId={Number(sprint) || null} />
        </>
    );
}
