import { useLocalSearchParams } from "expo-router";

import { SheetClose } from "@/components/sheet-close";
import { RemindScreen } from "@/features/flags/remind-screen";
import { TodoRemindScreen } from "@/features/todos/todo-remind-screen";

/** Of a message, or of a to-do. */
export default function Remind() {
    const { messageId, todoId } = useLocalSearchParams<{ messageId: string; todoId?: string }>();
    return (
        <>
            <SheetClose />
            {todoId ? <TodoRemindScreen id={todoId} /> : <RemindScreen messageId={messageId} />}
        </>
    );
}
