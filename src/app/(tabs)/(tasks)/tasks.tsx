import { TasksScreen } from "@/features/tasks/tasks-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("tasks");

export default function Tasks() {
    return <TasksScreen onReady={onReady} />;
}
