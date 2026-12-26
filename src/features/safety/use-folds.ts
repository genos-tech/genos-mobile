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
    chatKind: number | undefined,
    /** The message the screen was opened at: its run is open. */
    reveal?: string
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
    // Only as long as nobody was blocked meanwhile, and until "Hide" closes it.
    const [first] = useState(round);
    const [closed, setClosed] = useState<string>();
    const shownAt = round === first && closed !== reveal ? reveal : undefined;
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
            const revealed = shownAt !== undefined && run.ids.includes(shownAt);
            const shown = revealed || isOpened(run, open);
            const toggle = () => {
                const ids = new Set(open);
                for (const id of run.ids) {
                    if (shown) ids.delete(id);
                    else ids.add(id);
                }
                setOpened({ round, ids });
                if (shown && revealed) setClosed(reveal);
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
        [runs, open, round, t, shownAt, reveal]
    );
}
