/**
 * What a person can do with a comment of a task: the same as with a message, where the server has
 * it for comments. A flag and a reminder are those of the chat message that repeats the comment.
 */
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import type { MenuEntry, MenuItem } from "@/components/menu";
import { useDataState } from "@/features/data/data";
import { pickEmoji } from "@/features/emoji/pick";
import { useFlags, useTell } from "@/features/flags/use-flags";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { useToday } from "@/platform/use-today";
import type { Outcome } from "@shared/actions";
import { type AiAsk, askActions } from "@shared/ai-asks";
import { plainText, readBody } from "@shared/body";
import { compose, editable, type NamedPicture } from "@shared/compose";
import { format } from "@shared/format";
import type { Person } from "@shared/mentions";
import { sameBody } from "@shared/rich";
import type { TaskComment, TaskPage } from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

/** A comment whose words are in the field to be changed. */
export interface EditingComment {
    comment: TaskComment;
    text: string;
    people: Person[];
    emoji: NamedPicture[];
}

export const ASK_ICONS = {
    done: "checkmark.circle",
    cancel: "xmark.circle",
    again: "arrow.clockwise",
} as const;

export function useCommentActions(
    task: TaskPage["task"] | undefined,
    /** The address of the task on the website. */
    address: string | null,
    copyLink: (link: string) => void
) {
    const t = useMessages();
    const tasks = useTasks();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const router = useRouter();
    const times = useTimes();
    const now = useToday();
    const tell = useTell();
    const flags = useFlags();
    const [editing, setEditing] = useState<EditingComment | null>(null);

    const settle = (work: Promise<unknown>) =>
        void work.catch((error: unknown) =>
            tell(whyNot(error) === "offline" ? "offline" : "refused")
        );
    const toggle = (comment: TaskComment, emoji: string) => {
        if (!tasks || !task) return;
        haptics.selection();
        settle(tasks.react(task.id, comment.id, emoji));
    };
    /** From the picker a choice only ever adds: one already given is not taken back there. */
    const reactMore = async (comment: TaskComment) => {
        const emoji = await pickEmoji();
        if (!emoji) return;
        const given = comment.reactions?.some(
            (one) => one.emoji === emoji && one.user?.userId === tasks?.me
        );
        if (!given) toggle(comment, emoji);
    };
    const who = (comment: TaskComment, emoji: string) => {
        if (!task) return;
        router.push({
            pathname: "/reactions",
            params: { taskId: task.id, commentId: String(comment.id), emoji },
        });
    };

    const wordsOf = (comment: TaskComment) =>
        plainText(readBody(comment.body, t.chats.row.refs), t.chats.row.media);
    const edit = (comment: TaskComment) => {
        const content = editable(comment.body, t.chats.row.refs);
        if (content) setEditing({ comment, ...content });
        else Alert.alert(t.tasks.commentMenu.cannotEdit, t.chat.cannotEdit.body);
    };
    const remove = (comment: TaskComment) =>
        choose(
            t.tasks.commentMenu.deleteTitle,
            [
                {
                    title: t.chat.delete,
                    destructive: true,
                    run: () => {
                        if (tasks && task) settle(tasks.deleteComment(task.id, comment.id));
                    },
                },
            ],
            t.chat.cancel
        );
    const change = (outcome: Promise<Outcome> | undefined) => {
        haptics.selection();
        void outcome?.then(tell, () => tell("refused"));
    };
    const toDo = (comment: TaskComment, link: string) => {
        if (!data || !task) return;
        const project =
            task.projectId === null ? null : { id: task.projectId, name: task.projectName };
        const taken = data.capture.take({
            kind: "todo",
            text: wordsOf(comment).trim() || task.title,
            project,
            source: { href: link, from: t.chat.source.taskComment },
        });
        // The text is in the sheet all the same.
        taken.catch(() => {});
        router.push("/capture");
    };

    /** What only this person sees. Nothing for a comment that has no chat message behind it. */
    const marks = ({ messageId }: TaskComment): MenuItem[] => {
        if (!messageId || !data) return [];
        const flag = flags?.flags.get(messageId);
        const flagged = !!flag && !flag.completedAt;
        const at = flags?.reminders.get(messageId);
        return [
            ...(flagged
                ? [
                      {
                          title: t.chat.flagDone,
                          icon: "checkmark.circle",
                          run: () => change(data.flags.complete(messageId)),
                      },
                      {
                          title: t.chat.unflag,
                          icon: "flag.slash",
                          run: () => change(data.flags.unflag(messageId)),
                      },
                  ]
                : [
                      {
                          title: t.chat.flag,
                          icon: "flag",
                          run: () => change(data.flags.flag(messageId)),
                      },
                  ]),
            {
                title:
                    at === undefined
                        ? t.chat.remind
                        : format(t.chat.reminderSet, { time: times.ahead(at, now) }),
                icon: at === undefined ? "bell" : "bell.fill",
                run: () => router.push(`/remind?messageId=${messageId}`),
            },
        ];
    };

    /** The person's own ask in this comment: what can be done with it. */
    const askItems = (ask: AiAsk | undefined): MenuItem[] =>
        !ask || !tasks || !task
            ? []
            : askActions(ask).map((action) => ({
                  title: t.tasks.aiAsk[action],
                  icon: ASK_ICONS[action],
                  run: () => {
                      haptics.selection();
                      settle(tasks.askAct(task.id, ask.id, action));
                  },
              }));

    /** Flag, reminder and to-do behind one row, as in the menu of a message. */
    const keep = (comment: TaskComment, link: string | null): MenuEntry[] => {
        const items: MenuItem[] = [
            ...marks(comment),
            ...(link
                ? [
                      {
                          title: t.chat.addToTodo,
                          icon: "checklist" as const,
                          run: () => toDo(comment, link),
                      },
                  ]
                : []),
        ];
        // One thing alone stands in the menu itself.
        return items.length > 1 ? [{ title: t.chat.keepLater, icon: "bookmark", items }] : items;
    };

    const itemsOf = (comment: TaskComment, ask?: AiAsk): MenuEntry[] => {
        const mine = !!tasks?.me && comment.by.userId === tasks.me;
        const link = address ? `${address}/comment/${comment.id}` : null;
        return [
            ...askItems(ask),
            {
                title: t.reactions.add,
                icon: "face.smiling",
                run: () => void reactMore(comment),
            },
            {
                title: t.chat.copy,
                icon: "doc.on.doc",
                run: () => void Clipboard.setStringAsync(wordsOf(comment)),
            },
            ...(mine
                ? [{ title: t.chat.edit, icon: "pencil" as const, run: () => edit(comment) }]
                : []),
            ...keep(comment, link),
            ...(link
                ? [{ title: t.tasks.copyLink, icon: "link" as const, run: () => copyLink(link) }]
                : []),
            ...(mine
                ? [
                      {
                          title: t.chat.delete,
                          icon: "trash",
                          destructive: true,
                          run: () => remove(comment),
                      },
                  ]
                : []),
        ];
    };

    return {
        itemsOf,
        toggle,
        reactMore: (comment: TaskComment) => void reactMore(comment),
        who,
        editing,
        stopEditing: () => setEditing(null),
        /** Rejects when the words are not saved, and they stay in the field. */
        async save(text: string, people: Person[], emoji: NamedPicture[]) {
            const saved = editing;
            if (!saved || !tasks || !task) return;
            const changed = compose(text, people, emoji);
            if (!changed) return;
            // The field writes the same words in its own way: what they say is compared.
            const was = compose(saved.text, people, emoji);
            if (!was || !sameBody(was.body, changed.body)) {
                await tasks.editComment(task.id, saved.comment.id, changed.body);
            }
            setEditing((now) => (now === saved ? null : now));
        },
    };
}
