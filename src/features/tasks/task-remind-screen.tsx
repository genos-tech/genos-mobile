import { useEffect, useState } from "react";

import { Button } from "@/components/button";
import { TakingShape } from "@/components/loading/taking-shape";
import { Message } from "@/components/message-view";
import { RemindSheet } from "@/features/flags/remind-screen";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import type { RemindOutcome } from "@shared/flags";
import type { TaskServer } from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

/** When the person wants to be reminded of a task. */
export function TaskRemindScreen({ id }: { id: string }) {
    const t = useMessages();
    const tasks = useTasks();
    /** Undefined until the server has said, and false when it cannot. */
    const [current, setCurrent] = useState<number | null | false>();
    const [tried, setTried] = useState(0);
    useEffect(() => {
        if (!tasks) return;
        let here = true;
        void tasks
            .ask((server) => server.reminder(id))
            .then((at) => {
                if (!here) return;
                setCurrent(at);
                markScreenOpened("remind");
            })
            .catch(() => here && setCurrent(false));
        return () => {
            here = false;
        };
    }, [tasks, id, tried]);

    if (current === undefined) return <TakingShape shape="sheet" />;
    if (current === false) {
        const retry = () => {
            setCurrent(undefined);
            setTried(tried + 1);
        };
        return (
            <Message icon="exclamationmark.circle" title={t.error.title}>
                <Button title={t.error.retry} onPress={retry} />
            </Message>
        );
    }
    const send = async (work: (server: TaskServer) => Promise<void>): Promise<RemindOutcome> => {
        try {
            await tasks!.ask(work);
            tasks!.forgetBeside(`reminder:${id}`);
            return "done";
        } catch (error) {
            const why = whyNot(error);
            return why === "failed" ? "unsure" : why;
        }
    };
    return (
        <RemindSheet
            body={t.tasks.reminds}
            current={current}
            remind={(at) => send((server) => server.remind(id, at))}
            cancel={() => send((server) => server.cancelReminder(id))}
        />
    );
}
