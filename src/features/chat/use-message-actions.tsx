import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Alert } from "react-native";

import type { MenuItem as Choice } from "@/components/menu";
import { type Data, useDataState } from "@/features/data/data";
import { pickEmoji } from "@/features/emoji/pick";
import { useIsPinned, usePin, usePins } from "@/features/chat-page/use-pins";
import { useFlags, useTell } from "@/features/flags/use-flags";
import { askAbout, askNaming } from "@/features/ask/open-ask";
import { openReport, writerOf } from "@/features/safety/actions";
import { useSafetyOn } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { useToday } from "@/platform/use-today";
import { icons } from "@/theme";
import { working } from "@/features/working/working";
import { canDelete, isMine, type Outcome } from "@shared/actions";
import { bodyOf, plainText, readBody } from "@shared/body";
import { canPin } from "@shared/chat-pins";
import type { CaptureThread } from "@shared/capture";
import { chatName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { compose, editable, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import { format } from "@shared/format";
import { messageRef } from "@shared/ask-refs";
import { messageAddress } from "@shared/links";
import type { Message, Unsent } from "@shared/messages";
import { reactionsOf } from "@shared/reactions";
import { sameBody } from "@shared/rich";

import { type MenuEntry, type MenuGroup, type MenuItem, MessageMenu } from "./message-menu";
import { useCopyLink } from "./use-copy-link";
import type { Me, RowActions } from "./message-row";

/** A message whose text is in the field to be changed. */
export interface Editing {
    message: Message;
    text: string;
    people: Person[];
    emoji: NamedPicture[];
}

/** Which words say where a message is. */
function placeOf({ taskId, isThreadReply, channelKind }: Message, kind: number | undefined) {
    if (taskId != null) return isThreadReply ? "taskComment" : "task";
    switch (Number(channelKind ?? kind)) {
        case ChatKind.direct:
            return isThreadReply ? "directThread" : "direct";
        case ChatKind.people:
            return isThreadReply ? "peopleThread" : "people";
        case ChatKind.project:
            return "project";
        default:
            return isThreadReply ? "groupThread" : "group";
    }
}

/**
 * What a person can do with the messages of a screen: the menu to draw, what the rows call, and
 * the message that is being edited. `onReply` is left out where there is no thread to open. In an
 * archived chat a thread is still opened to read it, but nothing in it is changed.
 * `answered`: the first message of the thread on screen, once it has replies.
 */
export function useMessageActions(
    me: Me,
    times: Times,
    onReply?: (message: Message) => void,
    archived = false,
    answered?: string
): {
    menu: ReactNode;
    rows: RowActions;
    reportItems: (message: Message) => MenuItem[];
    /** The menu with one of its groups open, for a picture of it. */
    openAt: (message: Message, group: MenuGroup["id"]) => void;
    editing: Editing | null;
    stopEditing: () => void;
    save: (text: string, people: Person[], emoji: NamedPicture[]) => Promise<void>;
    /** Says that a link was copied, for a few seconds. */
    copied: string | null;
    copyLink: (message: Message) => Promise<void>;
    /** Quick capture, for the task of a thread. */
    makeTask: (message: Message, thread: CaptureThread) => void;
} {
    const t = useMessages();
    const state = useDataState();
    const data: Data | null = state.status === "ready" ? state.data : null;
    const [open, setOpen] = useState<Message | null>(null);
    const [start, setStart] = useState<MenuGroup["id"]>();
    const [editing, setEditing] = useState<Editing | null>(null);

    const tell = useTell();
    const pins = usePins(open?.channelId ?? "", false);
    const pinned = useIsPinned(open);
    const pin = usePin();
    const flags = useFlags();
    // Without `onReply` this is a thread's screen, and a link leads into the thread.
    const { copied, copyLink } = useCopyLink(!onReply);
    const now = useToday();
    const safetyOn = useSafetyOn();
    const react = useCallback(
        (message: Message, emoji: string) =>
            void data?.actions.react(message, emoji).then(tell, () => tell("refused")),
        [data, tell]
    );
    /** From the picker a choice only ever adds: one already given is not taken back there. */
    const reactMore = useCallback(
        async (message: Message) => {
            const value = await pickEmoji();
            if (!value) return;
            const given = reactionsOf(message).some(
                (one) => one.emoji === value && one.user?.userId === me.userId
            );
            if (!given) react(message, value);
        },
        [react, me.userId]
    );
    const who = useCallback(
        (message: Message, emoji?: string) =>
            router.push({
                pathname: "/reactions",
                params: { messageId: message.id, ...(emoji && { emoji }) },
            }),
        []
    );
    const notSent = useCallback(
        (item: Unsent, text: string): Choice[] => [
            ...(item.failed
                ? [
                      {
                          title: t.error.retry,
                          icon: "arrow.clockwise" as const,
                          run: () => {
                              data?.refusals?.clear(item.parentId ?? item.channelId);
                              void data?.sync?.retry(item.correlationId);
                          },
                      },
                  ]
                : []),
            {
                title: t.chat.copy,
                icon: "doc.on.doc",
                run: () => void Clipboard.setStringAsync(text),
            },
            {
                title: t.chat.delete,
                icon: "trash",
                destructive: true,
                run: () => {
                    data?.refusals?.clear(item.parentId ?? item.channelId);
                    void data?.store.removeUnsent(item.correlationId, item.failed);
                },
            },
        ],
        [t, data]
    );
    const rows = useMemo<RowActions>(
        () => ({
            menu: (message) => {
                setStart(undefined);
                setOpen(message);
            },
            reply: onReply,
            // A tap on a reaction still says something: who gave it.
            react: archived ? who : react,
            reactMore: archived ? undefined : (message) => void reactMore(message),
            who,
            notSent,
        }),
        [onReply, react, reactMore, who, notSent, archived]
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
                    run: () => {
                        if (!data) return;
                        const gone = () => data.actions.remove(message);
                        void working("deleting", gone).then(tell, () => tell("refused"));
                    },
                },
            ],
            t.chat.cancel
        );
    const textOf = (message: Message): string =>
        message.taskId != null && typeof message.bodyText === "string"
            ? message.bodyText
            : plainText(readBody(bodyOf(message), t.chats.row.refs), t.chats.row.media);

    const change = (outcome: Promise<Outcome> | undefined) => {
        haptics.selection();
        void outcome?.then(tell, () => tell("refused"));
    };
    /** Quick capture opens with the words of the message, and a link back to it. */
    const capture = (kind: "todo" | "task", message: Message, thread?: CaptureThread) => {
        if (!data) return;
        const chat = data.chats.get().chats.find(({ id }) => id === message.channelId) ?? null;
        const sender = (message.sender as { userName?: string } | null)?.userName;
        const text =
            textOf(message).trim() ||
            format(t.chat.messageFrom, { name: sender || t.chat.someone });
        // Also when quick capture does not know it yet: a task must not go to another project.
        const project =
            typeof chat?.projectId === "number"
                ? { id: chat.projectId, name: chatName(chat, data.userId, t.chats.row) }
                : null;
        const source = {
            href: messageAddress(message, chat),
            from: t.chat.source[placeOf(message, chat?.kind)],
        };
        const taken = data.capture.take({ kind, text, project, source, thread });
        // The text is in the sheet all the same.
        taken.catch(() => {});
        router.push("/capture");
    };
    /** What only this person sees: flags, reminders, and what they make of a message. */
    const later = (message: Message): MenuItem[] => {
        const { id } = message;
        const flag = flags?.flags.get(id);
        const flagged = !!flag && !flag.completedAt;
        const at = flags?.reminders.get(id);
        return [
            ...(flagged
                ? [
                      {
                          title: t.chat.flagDone,
                          icon: "checkmark.circle" as const,
                          apart: true,
                          stays: true,
                          run: () => change(data?.flags.complete(id)),
                      },
                      {
                          title: t.chat.unflag,
                          icon: "flag.slash" as const,
                          stays: true,
                          run: () => change(data?.flags.unflag(id)),
                      },
                  ]
                : [
                      {
                          title: t.chat.flag,
                          icon: "flag" as const,
                          apart: true,
                          stays: true,
                          run: () => change(data?.flags.flag(id)),
                      },
                  ]),
            {
                title:
                    at === undefined
                        ? t.chat.remind
                        : format(t.chat.reminderSet, { time: times.ahead(at, now) }),
                icon: at === undefined ? "bell" : "bell.fill",
                run: () => router.push(`/remind?messageId=${id}`),
            },
            {
                title: t.chat.addToTodo,
                icon: "checklist",
                apart: true,
                run: () => capture("todo", message),
            },
            // It is a task already.
            ...(message.taskId != null
                ? []
                : [
                      {
                          title: t.chat.createTask,
                          icon: icons.task,
                          run: () => capture("task", message),
                      },
                  ]),
        ];
    };

    /** Last in the menu: not for the person's own, nor for what the app wrote. */
    const report = (message: Message): MenuItem[] => {
        const writer = safetyOn ? writerOf(message.sender) : null;
        // A task's card is the app's line about a task.
        const card = message.taskId != null && !message.isThreadReply;
        if (!writer || writer.id === me.userId || card) return [];
        return [
            {
                title: t.safety.report.message,
                icon: "exclamationmark.bubble",
                apart: true,
                run: () =>
                    openReport({
                        item: { kind: "message", messageId: message.id },
                        title: "message",
                        quote: {
                            name: writer.name,
                            time: times.moment(Date.parse(message.tsSent), now),
                            text: textOf(message),
                        },
                        person: writer,
                    }),
            },
        ];
    };

    /** About the thread from its first message, and about the one message from any other. */
    const askGenos = (message: Message): MenuItem[] => {
        if (!data) return [];
        const chat = data.chats.get().chats.find(({ id }) => id === message.channelId);
        const chatType = Number(message.channelKind ?? chat?.kind);
        const sender = (message.sender as { userName?: string } | null)?.userName;
        const run = () => {
            const { id, channelId: chatId } = message;
            if (id === answered && chatType) {
                return askAbout(data.ask, t, { kind: "thread", chatType, chatId, rootId: id });
            }
            const writer = sender || t.chat.someone;
            const time = times.clock(Date.parse(message.tsSent));
            askNaming(data.ask, t, messageRef(id, writer, time, data.ask.get().picked ?? []));
        };
        return [{ title: t.ask.open, icon: "sparkles", apart: true, run }];
    };

    /** Flag, reminder, to-do and task behind one row, which says what of it is set already. */
    const keep = (message: Message): MenuGroup => {
        const flag = flags?.flags.get(message.id);
        const at = flags?.reminders.get(message.id);
        const set = [
            flag && !flag.completedAt && t.chat.flagged,
            at !== undefined && format(t.chat.reminderSet, { time: times.ahead(at, now) }),
        ].filter(Boolean);
        return {
            id: "keep",
            title: t.chat.keepLater,
            icon: "bookmark",
            detail: set.length ? set.join(t.project.between) : undefined,
            items: later(message),
        };
    };

    /** What is wanted less often. One thing alone stands in the menu itself. */
    const more = (message: Message): MenuEntry[] => {
        const items: MenuItem[] = [
            {
                title: t.tasks.copyLink,
                icon: "link",
                stays: true,
                run: () => void copyLink(message),
            },
            ...(pins && canPin(message) && !archived
                ? [
                      {
                          title: pinned ? t.pinned.unpin : t.pinned.pin,
                          icon: pinned ? ("pin.slash" as const) : ("pin" as const),
                          stays: true,
                          run: () => pin(message, !pinned),
                      },
                  ]
                : []),
        ];
        return items.length > 1
            ? [{ id: "more", title: t.chat.moreActions, icon: "ellipsis.circle", items }]
            : items;
    };

    const itemsOf = (message: Message): MenuEntry[] => {
        const task = message.taskId != null;
        return [
            ...(onReply && !task && !archived
                ? [
                      {
                          title: t.chat.thread.reply,
                          icon: "arrowshape.turn.up.backward" as const,
                          run: () => onReply(message),
                      },
                  ]
                : []),
            {
                title: t.chat.copy,
                icon: "doc.on.doc",
                stays: true,
                run: () => void Clipboard.setStringAsync(textOf(message)),
            },
            ...(isMine(message, me.userId) && !task && !archived
                ? [{ title: t.chat.edit, icon: "pencil" as const, run: () => edit(message) }]
                : []),
            ...askGenos(message),
            keep(message),
            ...more(message),
            ...(canDelete(message, me.userId) && !task && !archived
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
            ...report(message),
        ];
    };

    return {
        menu: (
            <MessageMenu
                message={open}
                me={me}
                times={times}
                items={open ? itemsOf(open) : []}
                start={start}
                onReact={archived ? undefined : react}
                onMore={(message) => void reactMore(message)}
                onClose={() => setOpen(null)}
            />
        ),
        rows,
        /** The menu line that reports a message: none where it cannot be. */
        reportItems: report,
        openAt: (message, group) => {
            setStart(group);
            setOpen(message);
        },
        copied,
        copyLink,
        makeTask: (message, thread) => capture("task", message, thread),
        editing,
        stopEditing: () => setEditing(null),
        async save(text, people, emoji) {
            // By the time there is an answer, another message can be in the field.
            const saved = editing;
            if (!saved || !data) return;
            const changed = compose(text, people, emoji);
            if (!changed) return;
            // The field writes the same message in its own way: what it says is compared.
            const was = compose(saved.text, people, emoji);
            if (!was || !sameBody(was.body, changed.body)) {
                const { body, bodyText } = changed;
                // Rejects with the content filter's reason, which the field shows.
                const outcome = await data.actions.edit(saved.message, body, bodyText);
                if (outcome !== "done") throw new Error(outcome);
            }
            setEditing((now) => (now === saved ? null : now));
        },
    };
}
