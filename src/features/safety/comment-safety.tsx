/** Report and block on a task's comments: what folds, and the way to report one. */
import { useState } from "react";

import type { MenuItem } from "@/components/menu";
import { useMessages } from "@/i18n";
import { plainText, readBody } from "@shared/body";
import { format } from "@shared/format";
import type { TaskComment } from "@shared/task-server";

import { openReport, writerOf } from "./actions";
import { useSafety, useSafetyState } from "./use-safety";

const writer = ({ by }: TaskComment) => writerOf({ userId: by.userId, userName: by.name });

/** The line of a comment by a blocked person, and whether its words are shown. */
export function useCommentFold(comment: TaskComment, marked: boolean) {
    const t = useMessages().safety.fold;
    const state = useSafetyState();
    const round = state?.round ?? 0;
    // A link to the comment opens it. Whoever is blocked afterwards closes all again.
    const [openedAt, setOpenedAt] = useState<number | null>(marked ? round : null);
    if (!state?.on || !state.ids.has(comment.by.userId)) return { line: null, hidden: false };
    const open = openedAt === round;
    const toggle = () => setOpenedAt(open ? null : round);
    return {
        line: { text: format(t.comment, { name: comment.by.name }), open, toggle },
        hidden: !open,
    };
}

/** The end of a comment's menu: report it. Somebody else's only, and not while this is off. */
export function useReportItems(taskId: string) {
    const t = useMessages();
    const safety = useSafety();
    const state = useSafetyState();
    return (comment: TaskComment, time: string): MenuItem[] => {
        const person = writer(comment);
        if (!state?.on || !person || person.id === safety?.userId) return [];
        const report = () =>
            openReport({
                item: { kind: "task_comment", taskId: Number(taskId), commentId: comment.id },
                title: "comment",
                quote: {
                    name: person.name,
                    time,
                    text: plainText(readBody(comment.body, t.chats.row.refs), t.chats.row.media),
                },
                person,
            });
        return [{ title: t.safety.report.comment, icon: "exclamationmark.bubble", run: report }];
    };
}
