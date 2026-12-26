import { useLocalSearchParams } from "expo-router";

import { TagScreen } from "@/features/todos/tag-screen";

export default function TodoTag() {
    const { id, forTodo } = useLocalSearchParams<{ id?: string; forTodo?: string }>();
    return <TagScreen id={id ? Number(id) : null} forTodo={forTodo ?? null} />;
}
