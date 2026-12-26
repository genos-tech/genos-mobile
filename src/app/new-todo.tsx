import { useEffect } from "react";

import { NewTodoScreen } from "@/features/todos/new-todo-screen";
import { markScreenOpened } from "@/platform/simulator-check";

export default function NewTodo() {
    useEffect(() => markScreenOpened("new-todo"), []);
    return <NewTodoScreen />;
}
