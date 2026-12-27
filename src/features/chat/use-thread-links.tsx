/** The tasks, the note and the mute of a thread: what its "…" offers, and what the thread shows. */
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import type { MenuItem } from "@/components/menu";
import type { Data } from "@/features/data/data";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { icons } from "@/theme";
import { ApiError } from "@shared/api";
import { bodyOf, plainText, readBody } from "@shared/body";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";
import type { ThreadNote, ThreadPlace, ThreadTask } from "@shared/thread-links";

/** As much of the message as the web app puts into the name of a muted thread. */
const NAME_LENGTH = 60;

export function useThreadLinks({
    data,
    root,
    kind,
    chatName,
    archived,
    offline,
    onCopyLink,
    onMakeTask,
    onMessage,
}: {
    data: Data | null;
    root: Message | null;
    /** The kind of the chat, once it is known. */
    kind: number | undefined;
    chatName: string;
    archived: boolean;
    offline: boolean;
    onCopyLink: (root: Message) => void;
    onMakeTask: (root: Message, place: ThreadPlace) => void;
    /** The menu of the message the thread is about. */
    onMessage: (root: Message) => void;
}) {
    const t = useMessages();
    const s = t.chat.thread;
    const focused = useIsFocused();
    const links = data?.threadLinks;
    const rootId = root?.id;
    const chatId = root?.channelId;
    // Each is undefined until the server has said.
    const [muted, setMuted] = useState<boolean>();
    const [tasks, setTasks] = useState<ThreadTask[]>();
    const [note, setNote] = useState<ThreadNote | null>();
    const [making, setMaking] = useState(false);
    const busy = useRef(false);
    const own = kind !== undefined && kind !== ChatKind.project;
    // Asked again when the screen is back in front: a task may have been made meanwhile.
    useEffect(() => {
        if (!links || offline || !focused || !rootId || !chatId || kind === undefined) return;
        let here = true;
        const place = { kind, chatId, rootId };
        const ask = <T,>(answer: Promise<T>, set: (value: T) => void) =>
            void answer.then((value) => here && set(value)).catch(() => {});
        ask(links.muted(rootId), setMuted);
        // A project's thread is about a task already, which has a note of its own.
        if (own) {
            ask(links.tasks(place), setTasks);
            ask(links.note(place), setNote);
        }
        return () => {
            here = false;
        };
    }, [links, offline, focused, rootId, chatId, kind, own]);

    if (!root || !links || !data) return { items: [], tasks: [], note: null, muted, making };
    const place = kind === undefined ? null : { kind, chatId: root.channelId, rootId: root.id };
    const words = plainText(readBody(bodyOf(root), t.chats.row.refs), t.chats.row.media)
        .replace(/\s+/g, " ")
        .trim();
    const short = Array.from(words).slice(0, NAME_LENGTH).join("");
    /** One that somebody else in the chat made is the thread's note as well. */
    const shared =
        note === null
            ? data.notes
                  .get()
                  .value?.notes.find(
                      (one) => one.kind === "chat" && one.link?.threadId === root.id
                  )
            : undefined;
    const known = note ?? shared ?? null;
    // With several, each has its row under the message instead.
    const taskId =
        own && tasks && tasks.length > 1
            ? null
            : root.taskId != null
              ? String(root.taskId)
              : (tasks?.[0]?.id ?? null);

    const mute = (on: boolean) => {
        if (!place) return;
        haptics.selection();
        setMuted(on);
        links
            .mute(place, on, format("{chat}: {text}", { chat: chatName, text: short }))
            .catch((error: unknown) => {
                setMuted(!on);
                const words =
                    error instanceof ApiError && error.kind === "offline"
                        ? t.chat.offlineAction
                        : t.chat.refused;
                Alert.alert(words.title, words.body);
            });
    };
    const open = ({ id }: { id: string }) => openScreen({ screen: "note", id, kind: "chat" });
    const makeNote = () => {
        // Each request would make one more.
        if (!place || busy.current) return;
        busy.current = true;
        setMaking(true);
        links
            .addNote(place, short || s.noteTitle)
            .then(
                (made) => {
                    setNote(made);
                    open(made);
                },
                (error: unknown) => {
                    const why = !(error instanceof ApiError)
                        ? "failed"
                        : error.limitReached
                          ? "limit"
                          : error.kind === "offline"
                            ? "offline"
                            : "failed";
                    Alert.alert(s.noteFailed.title, s.noteFailed[why]);
                }
            )
            .finally(() => {
                busy.current = false;
                setMaking(false);
            });
    };

    const items: MenuItem[] = [
        ...(taskId !== null
            ? [
                  {
                      title: s.openTask,
                      icon: icons.task,
                      run: () => openScreen({ screen: "task", id: taskId }),
                  },
              ]
            : []),
        // Any number can be made from it, except in a project: that thread is one task's own.
        ...(own && tasks && place && !archived
            ? [
                  {
                      title: s.createTask,
                      icon: taskId === null ? icons.task : ("plus" as const),
                      run: () => onMakeTask(root, place),
                  },
              ]
            : []),
        ...(known
            ? [{ title: s.openNote, icon: "doc.text" as const, run: () => open(known) }]
            : own && note === null && !archived
              ? [
                    {
                        title: s.createNote,
                        detail: s.noteFor,
                        icon: "doc.badge.plus" as const,
                        run: makeNote,
                    },
                ]
              : []),
        { title: t.tasks.copyLink, icon: "link", run: () => onCopyLink(root) },
        ...(muted === undefined
            ? []
            : [
                  {
                      title: muted ? t.tasks.unmute : t.tasks.mute,
                      icon: muted ? ("bell" as const) : ("bell.slash" as const),
                      run: () => mute(!muted),
                  },
              ]),
        { title: t.chat.menu, icon: "text.bubble", run: () => onMessage(root) },
    ];
    // The card of a project's task is the first message itself.
    return { items, tasks: own ? (tasks ?? []) : [], note: known, muted, making };
}
