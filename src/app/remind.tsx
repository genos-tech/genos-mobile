import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { RemindScreen } from "@/features/flags/remind-screen";
import { TaskRemindScreen } from "@/features/tasks/task-remind-screen";
import { TodoRemindScreen } from "@/features/todos/todo-remind-screen";

/** Of a message, of a to-do or of a task. */
export default function Remind() {
    const { messageId, todoId, taskId } = useLocalSearchParams<{
        messageId: string;
        todoId?: string;
        taskId?: string;
    }>();
    return (
        <>
            <SheetClose />
            {taskId ? (
                <TaskRemindScreen id={taskId} />
            ) : todoId ? (
                <TodoRemindScreen id={todoId} />
            ) : (
                <RemindScreen messageId={messageId} />
            )}
        </>
    );
}
