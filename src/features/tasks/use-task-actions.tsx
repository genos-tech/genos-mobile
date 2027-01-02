/** What the "…" of a task page does with the task as a whole, and what it shows of that. */
import { format } from "@shared/format";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import type { MenuItem } from "@/components/menu";
import { Named } from "@/features/pick/option";
import { openPick } from "@/features/pick/pick";
import { useIconScale } from "@/theme";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { useToday } from "@/platform/use-today";
import { useTestPress } from "@/platform/test-press";
import { working } from "@/features/working/working";
import { ApiError } from "@shared/api";
import { EFFORTS, type TaskPage } from "@shared/task-server";

import { EffortDot, effortName } from "./status";
import { whyNot } from "./use-edits";
import { useOffline, useTasks } from "./use-tasks";

/** `offerEffort`: the page has no row for the effort, so it is set from here. */
export function useTaskActions(task: TaskPage["task"] | undefined, offerEffort = false) {
    const t = useMessages();
    const tasks = useTasks();
    const router = useRouter();
    const offline = useOffline();
    const focused = useIsFocused();
    const id = task?.id;
    /** Undefined until the server has said. */
    const [muted, setMuted] = useState<boolean>();
    const [reminder, setReminder] = useState<number | null>();
    const times = useTimes();
    const scale = useIconScale();
    /** Null where there is none. Undefined until the server has said. */
    const [note, setNote] = useState<string | null>();
    const [making, setMaking] = useState(false);
    const busy = useRef(false);
    const front = useRef(focused);
    useEffect(() => {
        front.current = focused;
        return () => {
            front.current = false;
        };
    }, [focused]);
    const projectId = task?.projectId ?? null;
    const now = useToday();
    // Asked again when the page is back in front.
    useEffect(() => {
        if (!tasks || offline || !focused || !id) return;
        let here = true;
        void tasks
            .beside(id, `muted:${id}`, (server) => server.muted(id))
            .then((found) => here && setMuted(found))
            .catch(() => {});
        void tasks
            .beside(id, `reminder:${id}`, (server) => server.reminder(id))
            .then((at) => here && setReminder(at))
            .catch(() => {});
        if (projectId !== null) {
            void tasks
                .beside(id, `note:${id}`, (server) => server.note(id, projectId))
                .then((found) => here && setNote(found))
                .catch(() => {});
        }
        return () => {
            here = false;
        };
    }, [tasks, offline, focused, id, projectId]);

    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    const remove = () => {
        if (!tasks || !task) return;
        if (tasks.isOffline()) return say("offline");
        Alert.alert(format(t.tasks.deleteNamed, { title: task.title }), t.tasks.deleteBody, [
            { text: t.chat.cancel, style: "cancel" },
            {
                text: t.tasks.deleteTask,
                style: "destructive",
                onPress: () =>
                    void working("deleting", () => tasks.remove(task.id)).then(
                        () => {
                            haptics.success();
                            router.back();
                        },
                        (error: unknown) => say(whyNot(error))
                    ),
            },
        ]);
    };
    useTestPress("task-delete", task ? remove : null);

    const openNote = (noteId: string) => openScreen({ screen: "note", id: noteId, kind: "task" });
    const makeNote = () => {
        if (!tasks || !task || projectId === null || busy.current) return;
        const words = t.chat.thread.noteFailed;
        if (tasks.isOffline()) return Alert.alert(words.title, words.offline);
        busy.current = true;
        setMaking(true);
        working("creating", () =>
            tasks.ask((server) => server.addNote(task.id, projectId, task.title))
        )
            .then(
                (made) => {
                    tasks.forgetBeside(`note:${task.id}`);
                    setNote(made);
                    haptics.success();
                    // Not over another page, where the person has gone meanwhile.
                    if (front.current) openNote(made);
                },
                (error: unknown) => {
                    const why = whyNot(error);
                    Alert.alert(
                        words.title,
                        error instanceof ApiError && error.limitReached
                            ? words.limit
                            : why === "refused"
                              ? t.tasks.notChanged.refused
                              : words[why]
                    );
                }
            )
            .finally(() => {
                busy.current = false;
                setMaking(false);
            });
    };

    const mute = (on: boolean) => {
        if (!tasks || !task) return;
        haptics.selection();
        const before = muted;
        setMuted(on);
        tasks
            .ask((server) => server.mute(task.id, on, task.title))
            .then(() => tasks.forgetBeside(`muted:${task.id}`))
            .catch((error: unknown) => {
                setMuted(before);
                say(whyNot(error));
            });
    };

    if (!task) return { items: [], rows: [], making };
    const remind = () => {
        if (!tasks || tasks.isOffline()) return say("offline");
        router.push(`/remind?taskId=${task.id}`);
    };
    const reminded = reminder
        ? [
              {
                  name: t.tasks.reminder,
                  value: times.ahead(reminder, now),
                  icon: "bell.fill" as const,
                  choose: remind,
              },
          ]
        : [];
    /** A field of the page, only while there is something to say. */
    const bell = muted
        ? [
              {
                  name: t.tasks.notifications,
                  value: t.tasks.muted,
                  icon: "bell.slash" as const,
                  choose: () => mute(false),
              },
          ]
        : [];
    const rows = [...reminded, ...bell];
    const effort = () => {
        if (!tasks || tasks.isOffline()) return say("offline");
        openPick(router, {
            title: t.tasks.effort,
            options: EFFORTS.map((one) => ({
                key: one,
                name: effortName(one, t),
                shown: (
                    <Named
                        mark={<EffortDot effort={one} size={11 * scale} />}
                        name={effortName(one, t)}
                    />
                ),
            })),
            onPick: (picked) => {
                haptics.selection();
                tasks
                    .change(task.id, { effort: picked })
                    .catch((error: unknown) => say(whyNot(error)));
            },
        });
    };
    const items: MenuItem[] = [
        ...(offerEffort ? [{ title: t.tasks.effort, icon: "gauge.medium", run: effort }] : []),
        ...(note
            ? [{ title: t.tasks.openNote, icon: "doc.text", run: () => openNote(note) }]
            : note === null
              ? [{ title: t.chat.thread.createNote, icon: "doc.badge.plus", run: makeNote }]
              : []),
        ...(task.thread
            ? [
                  {
                      title: t.tasks.openThread,
                      icon: "bubble.left.and.bubble.right",
                      run: () =>
                          openScreen({
                              screen: "chat",
                              id: task.thread!.chatId,
                              threadId: task.thread!.threadId,
                          }),
                  },
              ]
            : []),
        {
            title: t.tasks.history,
            icon: "clock",
            run: () => router.push(`/history?taskId=${task.id}`),
        },
        { title: t.chat.remind, icon: "bell", run: remind },
        ...(muted === undefined
            ? []
            : [
                  {
                      title: muted ? t.tasks.unmute : t.tasks.mute,
                      icon: muted ? "bell" : "bell.slash",
                      run: () => mute(!muted),
                  },
              ]),
        // The same as on the website: a finished task stays, and a milestone is another thing.
        ...(task.isMilestone || task.status === "Closed"
            ? []
            : [{ title: t.tasks.deleteTask, icon: "trash", destructive: true, run: remove }]),
    ];
    return { items, rows, making };
}
