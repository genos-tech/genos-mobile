/** What stands on a sheet while there is no list to show: it is coming, or it did not. */
import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { TaskSkeleton } from "@/features/tasks/task-skeleton";
import { useMessages } from "@/i18n";
import type { TodosState } from "@shared/todos";

import { useTodoActions } from "./use-todos";

export function NotLoaded({ status }: { status: TodosState["status"] }) {
    const t = useMessages();
    const todos = useTodoActions();
    if (status !== "failed") return <TaskSkeleton rows={4} screen />;
    return (
        <Message
            icon="exclamationmark.circle"
            title={t.todos.failed.title}
            body={t.todos.failed.body}
        >
            {todos ? <Button title={t.error.retry} onPress={() => void todos.again()} /> : null}
        </Message>
    );
}
