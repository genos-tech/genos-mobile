import * as Clipboard from "expo-clipboard";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Alert } from "react-native";

import { type Data, useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { choose } from "@/platform/choose";
import { canDelete, isMine, type Outcome } from "@shared/actions";
import { bodyOf, plainText, readBody } from "@shared/body";
import { compose, editable } from "@shared/compose";
import type { Person } from "@shared/mentions";
import type { Message, Unsent } from "@shared/messages";

import { type MenuItem, MessageMenu } from "./message-menu";
import type { Me, RowActions } from "./message-row";

/** A message whose text is in the field to be changed. */
export interface Editing {
    message: Message;
    text: string;
    people: Person[];
}

/**
 * What a person can do with the messages of a screen: the menu to draw, what the rows call, and
 * the message that is being edited. `onReply` is left out where there is no thread to open.
 */
export function useMessageActions(
    me: Me,
    times: Times,
    onReply?: (message: Message) => void
): {
    menu: ReactNode;
    rows: RowActions;
    editing: Editing | null;
    stopEditing: () => void;
    save: (text: string, people: Person[]) => Promise<void>;
} {
    const t = useMessages();
    const state = useDataState();
    const data: Data | null = state.status === "ready" ? state.data : null;
    const [open, setOpen] = useState<Message | null>(null);
    const [editing, setEditing] = useState<Editing | null>(null);

    const tell = useCallback(
        (outcome: Outcome) => {
            if (outcome === "done") return;
            const words = outcome === "offline" ? t.chat.offlineAction : t.chat.refused;
            Alert.alert(words.title, words.body);
        },
        [t]
    );
    const react = useCallback(
        (message: Message, emoji: string) =>
            void data?.actions.react(message, emoji).then(tell, () => tell("refused")),
        [data, tell]
    );
    const notSent = useCallback(
        (item: Unsent, text: string) =>
            choose(
                item.failed ? t.chat.notSentTitle : t.file.waiting,
                [
                    ...(item.failed
                        ? [
                              {
                                  title: t.error.retry,
                                  run: () => void data?.sync?.retry(item.correlationId),
                              },
                          ]
                        : []),
                    { title: t.chat.copy, run: () => void Clipboard.setStringAsync(text) },
                    {
                        title: t.chat.delete,
                        destructive: true,
                        run: () => void data?.store.removeUnsent(item.correlationId, item.failed),
                    },
                ],
                t.chat.cancel
            ),
        [t, data]
    );
    const rows = useMemo<RowActions>(
        () => ({ menu: setOpen, reply: onReply, react, notSent }),
        [onReply, react, notSent]
    );

    const edit = (message: Message) => {
        const content = editable(bodyOf(message), t.chats.row.refs);
        if (content) setEditing({ message, ...content });
        else Alert.alert(t.chat.cannotEdit.title, t.chat.cannotEdit.body);
    };
    const remove = (message: Message) =>
        choose(
            t.chat.deleteTitle,
            [
                {
                    title: t.chat.delete,
                    destructive: true,
                    run: () =>
                        void data?.actions.remove(message).then(tell, () => tell("refused")),
                },
            ],
            t.chat.cancel
        );
    const copy = (message: Message) =>
        void Clipboard.setStringAsync(
            message.taskId != null && typeof message.bodyText === "string"
                ? message.bodyText
                : plainText(readBody(bodyOf(message), t.chats.row.refs), t.chats.row.media)
        );

    const itemsOf = (message: Message): MenuItem[] => {
        const task = message.taskId != null;
        return [
            ...(onReply && !task
                ? [
                      {
                          title: t.chat.thread.reply,
                          icon: "arrowshape.turn.up.left" as const,
                          run: () => onReply(message),
                      },
                  ]
                : []),
            { title: t.chat.copy, icon: "doc.on.doc", run: () => copy(message) },
            ...(isMine(message, me.userId) && !task
                ? [{ title: t.chat.edit, icon: "pencil" as const, run: () => edit(message) }]
                : []),
            ...(canDelete(message, me.userId) && !task
                ? [
                      {
                          title: t.chat.delete,
                          icon: "trash" as const,
                          destructive: true,
                          apart: true,
                          run: () => remove(message),
                      },
                  ]
                : []),
        ];
    };

    return {
        menu: (
            <MessageMenu
                message={open}
                me={me}
                times={times}
                items={open ? itemsOf(open) : []}
                onReact={react}
                onClose={() => setOpen(null)}
            />
        ),
        rows,
        editing,
        stopEditing: () => setEditing(null),
        async save(text, people) {
            // By the time there is an answer, another message can be in the field.
            const saved = editing;
            if (!saved || !data) return;
            const changed = compose(text, people);
            if (!changed) return;
            if (text.trim() !== saved.text.trim()) {
                const { body, bodyText } = changed;
                const outcome = await data.actions.edit(saved.message, body, bodyText);
                if (outcome !== "done") throw new Error(outcome);
            }
            setEditing((now) => (now === saved ? null : now));
        },
    };
}
