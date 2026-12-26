/** Which messages of a chat or a thread are folded, and which of those were opened. */
import { useCallback, useMemo, useState } from "react";

import { useMessages } from "@/i18n";
import { foldedSender, foldRuns, isOpened } from "@shared/folding";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

import { useSafetyState } from "./use-safety";

export interface Fold {
    /** The line to draw above this message: the first of its run has it. */
    line: { text: string; open: boolean; toggle: () => void } | null;
    /** The message itself is not drawn. */
    hidden: boolean;
}

const none: ReadonlySet<string> = new Set();

export function useFolds(
    oldestFirst: readonly { message: Message; newDay: boolean }[],
    chatKind: number | undefined
): (messageId: string) => Fold | null {
    const t = useMessages().safety.fold;
    const safety = useSafetyState();
    /** Closed again when a person is newly blocked. */
    const [opened, setOpened] = useState<{ round: number; ids: ReadonlySet<string> }>({
        round: 0,
        ids: none,
    });
    const round = safety?.round ?? 0;
    const open = opened.round === round ? opened.ids : none;
    const runs = useMemo(
        () =>
            safety?.on
                ? foldRuns(
                      oldestFirst.map(({ message, newDay }) => ({
                          id: message.id,
                          from: foldedSender(message, safety, chatKind),
                          newDay,
                      }))
                  )
                : null,
        [oldestFirst, safety, chatKind]
    );

    return useCallback(
        (messageId: string) => {
            const run = runs?.get(messageId);
            if (!run) return null;
            const shown = isOpened(run, open);
            const toggle = () => {
                const ids = new Set(open);
                for (const id of run.ids) {
                    if (shown) ids.delete(id);
                    else ids.add(id);
                }
                setOpened({ round, ids });
            };
            const text = format(run.ids.length === 1 ? t.one : t.many, {
                name: run.name,
                count: run.ids.length,
            });
            return {
                line: run.first ? { text, open: shown, toggle } : null,
                hidden: !shown,
            };
        },
        [runs, open, round, t]
    );
}
