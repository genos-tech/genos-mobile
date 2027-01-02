/**
 * The reminder of a to-do that is being written: the same sheet as the one of a message, a to-do
 * and a task (`RemindSheet`). It gives back the moment, and keeps nothing itself.
 */
import { useEffect, useState } from "react";

import { RemindSheet } from "@/features/flags/remind-screen";
import { sheetAnswer } from "@/features/navigation/sheet-answer";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";

/** `at` null: the reminder is taken off. */
const sheet = sheetAnswer<{ at: number | null }>("/remind?draft=0");

export const askReminder = (set: number | null) => sheet.ask(`/remind?draft=${set ?? 0}`);

export function DraftRemindScreen({ set }: { set: string }) {
    const t = useMessages().todos;
    const [current] = useState(() => Number(set) || null);
    useEffect(() => {
        markScreenOpened("remind");
        return () => sheet.answer(null);
    }, []);
    const give = async (at: number | null) => {
        sheet.answer({ at });
        return "done" as const;
    };
    return (
        <RemindSheet body={t.reminds} current={current} remind={give} cancel={() => give(null)} />
    );
}
