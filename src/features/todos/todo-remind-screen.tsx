import { useEffect } from "react";

import { TakingShape } from "@/components/loading/taking-shape";
import { Message } from "@/components/message-view";
import { RemindSheet } from "@/features/flags/remind-screen";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";

import { useTodoActions, useTodos } from "./use-todos";

/** When the person wants to be reminded of a to-do. It is kept here at once, also offline. */
export function TodoRemindScreen({ id }: { id: string }) {
    const t = useMessages().todos;
    const todos = useTodoActions();
    const { status } = useTodos(false);
    const todo = todos?.find(id);
    const ready = Boolean(todo);
    useEffect(() => {
        if (ready) markScreenOpened("remind");
    }, [ready]);
    if (!todos || (!todo && status === "loading")) return <TakingShape shape="sheet" />;
    if (!todo) return <Message icon="checkmark.circle" title={t.gone.title} body={t.gone.body} />;
    const set = async (at: number | null) => {
        await todos.remind(id, at);
        return "done" as const;
    };
    return (
        <RemindSheet
            body={t.reminds}
            current={todo.remindAt}
            remind={set}
            cancel={() => set(null)}
        />
    );
}
