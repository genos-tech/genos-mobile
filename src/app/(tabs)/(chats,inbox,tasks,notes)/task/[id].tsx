import { useLocalSearchParams } from "expo-router";

import { TaskScreen } from "@/features/tasks/task-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("task");

export default function Task() {
    const { id, commentId } = useLocalSearchParams<{ id: string; commentId?: string }>();
    return <TaskScreen key={id} id={id} commentId={commentId} onReady={onReady} />;
}
