import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { HistoryScreen } from "@/features/tasks/history-screen";

export default function History() {
    const { taskId } = useLocalSearchParams<{ taskId: string }>();
    return (
        <>
            <SheetClose />
            <HistoryScreen id={taskId} />
        </>
    );
}
