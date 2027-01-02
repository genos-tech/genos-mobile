import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { DraftRemindScreen } from "@/features/capture/draft-remind";
import { RemindScreen } from "@/features/flags/remind-screen";
import { TaskRemindScreen } from "@/features/tasks/task-remind-screen";
import { TodoRemindScreen } from "@/features/todos/todo-remind-screen";

/** Of a message, of a to-do, of a task, or of the to-do that is being written (`draft`). */
export default function Remind() {
    const { messageId, todoId, taskId, draft } = useLocalSearchParams<{
        messageId: string;
        todoId?: string;
        taskId?: string;
        draft?: string;
    }>();
    return (
        <>
            <SheetClose />
            {draft !== undefined ? (
                <DraftRemindScreen set={draft} />
            ) : taskId ? (
                <TaskRemindScreen id={taskId} />
            ) : todoId ? (
                <TodoRemindScreen id={todoId} />
            ) : (
                <RemindScreen messageId={messageId} />
            )}
        </>
    );
}
