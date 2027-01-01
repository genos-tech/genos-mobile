/** Where a task hangs and what it waits for, as rows that can change them. */
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";

import type { MenuItem } from "@/components/menu";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { openPick } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import {
    ACTIVE,
    type ProjectPage,
    type TaskPage,
    type TaskRef,
    type TaskRow,
    type TaskServer,
} from "@shared/task-server";

import { whyNot } from "./use-edits";
import { useTasks } from "./use-tasks";

export type Relation = "milestone" | "parent" | "blockedBy" | "blocking";

export interface RelationRow {
    kind: Relation;
    name: string;
    refs: TaskRef[];
    /** At the row, when something is set. */
    items: MenuItem[];
    /** Opens the list to choose from. */
    add: () => void;
}

export function useRelations(task: TaskPage["task"]): RelationRow[] {
    const t = useMessages();
    const tasks = useTasks();
    const router = useRouter();
    const [busy, setBusy] = useState(false);
    const { id, projectId } = task;

    const say = (why: "offline" | "refused" | "failed") =>
        Alert.alert(t.tasks.notChanged.title, t.tasks.notChanged[why]);
    const run = async (work: (server: TaskServer) => Promise<void>) => {
        if (!tasks || busy) return;
        setBusy(true);
        haptics.selection();
        try {
            await working("saving", () => tasks.relate(id, work));
        } catch (error) {
            say(whyNot(error));
        } finally {
            setBusy(false);
        }
    };

    /** The unfinished tasks of the project, or its milestones. */
    const pick = async (title: string, kind: Relation, taken: TaskRef[]) => {
        if (!tasks || projectId === null) return;
        if (tasks.isOffline()) return say("offline");
        const key = `project:${projectId}` as const;
        // The list to choose from is read first.
        await working("working", () => tasks.refresh(key));
        const page = tasks.get(key).value as ProjectPage | null;
        if (!page) return say("failed");
        const not = new Set([id, ...taken.map((one) => one.id)]);
        const rows = page.rows.filter(
            (row: TaskRow) =>
                !not.has(row.id) &&
                ACTIVE.includes(row.status) &&
                (kind === "milestone"
                    ? row.isMilestone && row.milestoneId !== null
                    : kind !== "parent" || !row.isMilestone)
        );
        openPick(router, {
            title,
            search: t.tasks.search,
            none: t.tasks.noneToChoose,
            options: rows.map((row) => ({
                key: row.id,
                name: `${row.displayId} ${row.title}`,
                shown: (
                    <View>
                        <ThemedText>{row.title}</ThemedText>
                        <ThemedText variant="footnote">{row.displayId}</ThemedText>
                    </View>
                ),
            })),
            onPick: (chosen) => {
                const row = rows.find((one) => one.id === chosen)!;
                void run((server) =>
                    kind === "milestone"
                        ? server.move(id, { milestone: row.milestoneId })
                        : kind === "parent"
                          ? server.move(id, { parent: row.id })
                          : kind === "blockedBy"
                            ? server.block(row.id, id)
                            : server.block(id, row.id)
                );
            },
        });
    };

    if (projectId === null) return [];
    const open = (ref: TaskRef): MenuItem => ({
        title: format(t.tasks.openNamed, { title: ref.title }),
        icon: "arrow.up.forward",
        run: () => openScreen({ screen: "task", id: ref.id }),
    });
    const one = (kind: "milestone" | "parent", ref: TaskRef | null): RelationRow => {
        const name = kind === "milestone" ? t.tasks.milestone : t.tasks.parent;
        const add = () => void pick(name, kind, ref ? [ref] : []);
        return {
            kind,
            name,
            refs: ref ? [ref] : [],
            add,
            items: ref
                ? [
                      open(ref),
                      { title: t.tasks.change, icon: "arrow.triangle.2.circlepath", run: add },
                      {
                          title: t.tasks.remove,
                          icon: "xmark",
                          destructive: true,
                          run: () =>
                              void run((server) =>
                                  server.move(
                                      id,
                                      kind === "milestone" ? { milestone: null } : { parent: null }
                                  )
                              ),
                      },
                  ]
                : [],
        };
    };
    const many = (kind: "blockedBy" | "blocking", refs: TaskRef[]): RelationRow => {
        const name = kind === "blockedBy" ? t.tasks.blockedBy : t.tasks.blocking;
        const add = () => void pick(name, kind, refs);
        return {
            kind,
            name,
            refs,
            add,
            items: refs.length
                ? [
                      ...refs.map(open),
                      { title: t.tasks.addOne, icon: "plus", run: add },
                      ...refs.flatMap((ref) => {
                          const edge = task.edges?.[ref.id];
                          return edge === undefined
                              ? []
                              : [
                                    {
                                        title: format(t.tasks.removeNamed, { title: ref.title }),
                                        icon: "xmark",
                                        destructive: true,
                                        run: () => void run((server) => server.unblock(edge)),
                                    },
                                ];
                      }),
                  ]
                : [],
        };
    };
    return [
        // A milestone's row is the milestone: it has no place of its own to change.
        ...(task.isMilestone
            ? []
            : [one("milestone", task.milestone), one("parent", task.parent)]),
        many("blockedBy", task.blockedBy),
        ...(task.blocking ? [many("blocking", task.blocking)] : []),
    ];
}
