/**
 * How the page of a task begins: its title with the circle that finishes it, one line of facts
 * that each open their own choice, the open question of an AI app, and for a milestone how much
 * of it is done.
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useEffect, useMemo } from "react";
import { ActivityIndicator, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Menu } from "@/components/menu";
import { Press } from "@/components/press";
import { spokenActions } from "@/components/swipe";
import { ThemedText } from "@/components/themed-text";
import { RequestCard } from "@/features/inbox/request-card";
import { useChatNames, useInbox, useRequestActions } from "@/features/inbox/use-inbox";
import { openPerson } from "@/features/people/open-person";
import { Check } from "@/features/todos/check";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, radius, spacing, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { statusName, statusRow } from "@shared/task-list";
import type { TaskPage } from "@shared/task-server";

import { Bar } from "./plan-rows";
import { openProject } from "./project-line";
import { dueText, STATUS, StatusPill, statusWord, tintOf } from "./status";
import { TitleRow } from "./title-row";
import { useEditDescription } from "./use-description";
import { useEdits } from "./use-edits";
import { useOutsideAssignee } from "./use-outsiders";
import { useOpenRepeat } from "./use-repeat-sheet";
import { isFinished, useTaskAct } from "./use-task-swipe";
import { useTasks } from "./use-tasks";

const CIRCLE = 28;

export function TaskHead({ page: { task, statuses, done } }: { page: TaskPage }) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const scale = useIconScale();
    const edit = useEdits({ task, statuses });
    useTestPress("task-assignee", edit.assignee ?? null);
    useTestPress("task-assignee-outside", edit.assignOutsider ?? null);
    useTestPress("task-due", edit.due);
    useTestPress("task-collaborators", edit.collaborators ?? null);
    useTestPress("task-start", edit.start);
    useTestPress("task-tags", edit.tags ?? null);
    const editDescription = useEditDescription(task);
    useTestPress("task-description", editDescription);
    const openRepeat = useOpenRepeat(task, edit);
    useTestPress("task-repeat", openRepeat);
    const act = useTaskAct();
    // For the pictures: the circle, as a finger would press it.
    useTestPress(
        "task-close",
        task.isMilestone || isFinished(task) ? null : () => act(task, "close")
    );

    // A milestone's row names its reporter when nobody works on it: its own list says who does.
    const assigned = task.isMilestone ? (task.assigneePeople?.[0] ?? null) : task.assignee;
    const name = task.assignees[0] ?? (task.isMilestone ? undefined : assigned?.name);
    /** Whom the chip can open: only where it is sure that the name is theirs. */
    const person = assigned && assigned.name === name ? assigned : null;
    const outsider = useOutsideAssignee({ ...task, assignee: assigned });
    const due = dueText(task, today, times, t);
    const status = statusWord(statusName(task, statuses), t);
    const pill = {
        status: task.status,
        name: status,
        tint: tintOf(statusRow(task, statuses)),
        size: 20 * scale,
        said: `${t.tasks.status}, ${status}`,
    };
    const finished = isFinished(task);
    const { projectId } = task;

    return (
        <View>
            <View style={{ paddingHorizontal: spacing.md, paddingTop: 6, gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                    {/* Not for a milestone: that would finish everything under it with one tap. */}
                    {task.isMilestone ? null : (
                        <Check
                            done={task.status === "Closed"}
                            symbol={
                                task.status === "Rejected"
                                    ? { name: STATUS.Rejected.icon, color: colors.rejected }
                                    : undefined
                            }
                            size={CIRCLE * scale}
                            label={`${finished ? t.swipe.reopen : t.swipe.close}: ${task.title}`}
                            onPress={() => act(task, finished ? "reopen" : "close")}
                            style={{
                                minWidth: MIN_TOUCH,
                                minHeight: MIN_TOUCH,
                                marginTop: -6,
                                marginStart: -6,
                                paddingTop: 8,
                                paddingEnd: 6,
                            }}
                        />
                    )}
                    <View style={{ flex: 1 }}>
                        <TitleRow title={task.title} canEdit={edit.canEdit} onSave={edit.title} />
                    </View>
                </View>
                <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 12 }}
                >
                    {edit.offline ? (
                        <StatusPill {...pill} onPress={edit.sayOffline} />
                    ) : (
                        <Menu
                            label={t.tasks.status}
                            value={status}
                            items={edit.statusItems}
                            testPress="task-status"
                        >
                            {(held) => <StatusPill {...pill} held={held} />}
                        </Menu>
                    )}
                    <Fact
                        name={t.tasks.assignee}
                        value={name ?? t.tasks.nobody}
                        quiet={!name}
                        mark={
                            name ? (
                                <Avatar name={name} size={24 * scale} userId={person?.userId} />
                            ) : (
                                <Mark icon="person.crop.circle.dashed" />
                            )
                        }
                        busy={edit.asking === "assignee"}
                        onPress={edit.assignee}
                        person={person}
                    />
                    <Fact
                        name={t.tasks.due}
                        value={due?.text ?? t.tasks.groups.none}
                        quiet={!due}
                        color={due?.color}
                        mark={<Mark icon="calendar" color={due?.color} />}
                        onPress={edit.due}
                    />
                    {task.projectName ? (
                        <Fact
                            name={t.tasks.project}
                            value={task.projectName}
                            mark={<Mark icon="folder" />}
                            onPress={projectId === null ? undefined : () => openProject(projectId)}
                        />
                    ) : null}
                </View>
            </View>
            {outsider ? (
                <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.sm }}>
                    <ThemedText variant="footnote" style={{ color: colors.warn }}>
                        {format(t.outsider.cannotSee, { name: name ?? "" })}
                    </ThemedText>
                    <View style={{ alignItems: "flex-start" }}>
                        <Button
                            small
                            variant="link"
                            title={
                                outsider.mayAdd ? t.outsider.addToProject : t.outsider.askMember
                            }
                            onPress={edit.offline ? edit.sayOffline : outsider.add}
                        />
                    </View>
                </View>
            ) : null}
            <Questions taskId={task.id} />
            {task.isMilestone && done.total ? (
                <View
                    accessible
                    style={{
                        paddingHorizontal: spacing.md,
                        paddingBottom: spacing.sm,
                        gap: 6,
                    }}
                >
                    <ThemedText variant="secondary">
                        {format(t.tasks.plan.done, { closed: done.closed, total: done.total })}
                    </ThemedText>
                    <Bar closed={done.closed} total={done.total} />
                </View>
            ) : null}
        </View>
    );
}

/** The open questions of an AI app about this task, answered here as in the Inbox. */
function Questions({ taskId }: { taskId: string }) {
    const tasks = useTasks();
    const times = useTimes();
    const today = useToday();
    const me = tasks?.me ?? "";
    const { inbox, state } = useInbox();
    const actions = useRequestActions(inbox);
    const names = useChatNames(me);
    useEffect(() => {
        void inbox?.refresh();
    }, [inbox, taskId]);
    const asked = useMemo(
        () =>
            (state?.requests ?? []).filter(
                ({ entry }) => entry.kind === "question" && String(entry.taskId) === taskId
            ),
        [state?.requests, taskId]
    );
    if (!asked.length) return null;
    return (
        <View style={{ paddingBottom: spacing.sm, gap: spacing.sm }}>
            {asked.map((request) => (
                <RequestCard
                    key={request.entry.key}
                    request={request}
                    userId={me}
                    names={names}
                    times={times}
                    now={today}
                    draft={state?.drafts[request.entry.key] ?? ""}
                    offline={!!state?.offline}
                    actions={actions}
                    here
                />
            ))}
        </View>
    );
}

function Mark({ icon, color }: { icon: SymbolViewProps["name"]; color?: typeof colors.text }) {
    return (
        <SymbolView
            name={icon}
            tintColor={color ?? colors.textSecondary}
            size={17 * useIconScale()}
        />
    );
}

/** One fact of the task. A tap opens its own choice. */
function Fact({
    name,
    value,
    mark,
    quiet,
    color,
    busy,
    onPress,
    person,
}: {
    name: string;
    value: string;
    mark: ReactNode;
    /** Nothing is set. */
    quiet?: boolean;
    color?: typeof colors.text;
    busy?: boolean;
    onPress?: () => void;
    /** Whose picture is the mark: their page is an action of the chip. */
    person?: { userId: string; name: string } | null;
}) {
    const t = useMessages();
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${value}`}
            accessibilityState={{ busy }}
            disabled={!onPress}
            onPress={onPress}
            onLongPress={person ? () => openPerson(person.userId, person.name) : undefined}
            {...(person
                ? spokenActions({
                      key: "person",
                      title: t.person.title,
                      run: () => openPerson(person.userId, person.name),
                  })
                : null)}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                flexShrink: 1,
                minHeight: MIN_TOUCH,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: radius.full,
                backgroundColor: colors.surface,
            }}
        >
            {mark}
            <ThemedText
                style={{
                    flexShrink: 1,
                    color: color ?? (quiet ? colors.textSecondary : colors.text),
                }}
            >
                {value}
            </ThemedText>
            {busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : null}
        </Press>
    );
}
