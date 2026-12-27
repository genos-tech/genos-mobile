import { useLocalSearchParams } from "expo-router";

import { TaskRepeatScreen } from "@/features/tasks/repeat-screen";

export default function TaskRepeat() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <TaskRepeatScreen id={id} />;
}
