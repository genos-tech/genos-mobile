/** Report and block on a task's comments: what folds, and the way to report one. */
import { SymbolView } from "expo-symbols";
import { useState } from "react";

import { Menu } from "@/components/menu";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, useIconScale } from "@/theme";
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

/** "…" beside a comment of somebody else: report it. Nothing while report and block is off. */
export function CommentMenu({
    taskId,
    comment,
    time,
}: {
    taskId: string;
    comment: TaskComment;
    time: string;
}) {
    const t = useMessages();
    const safety = useSafety();
    const state = useSafetyState();
    const scale = useIconScale();
    const person = writer(comment);
    if (!state?.on || !person || person.id === safety?.userId) return null;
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
    return (
        <Menu
            label={format(t.safety.report.options, { name: person.name })}
            items={[
                { title: t.safety.report.comment, icon: "exclamationmark.bubble", run: report },
            ]}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
                // The row of the name keeps its height; the button reaches past it.
                marginVertical: -12,
                marginStart: "auto",
            }}
        >
            <SymbolView name="ellipsis" tintColor={colors.textSecondary} size={17 * scale} />
        </Menu>
    );
}
