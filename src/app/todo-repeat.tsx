import { useLocalSearchParams } from "expo-router";

import { RepeatScreen } from "@/features/todos/repeat-screen";

export default function TodoRepeat() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    return <RepeatScreen id={id ? Number(id) : null} />;
}
