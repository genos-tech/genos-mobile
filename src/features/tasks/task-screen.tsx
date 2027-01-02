/**
 * One task or milestone, from the device's copy at once. The description is only read here: its
 * button opens the editor on a screen of its own.
 */
import * as Clipboard from "expo-clipboard";
import { Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    AccessibilityInfo,
    ActivityIndicator,
    FlatList,
    Linking,
    RefreshControl,
    View,
    Pressable,
    Settings,
    type HostInstance,
} from "react-native";

import { Menu, type MenuHandle, type MenuItem } from "@/components/menu";
import { Heading } from "@/components/heading";
import { FoldRow } from "@/components/fold-row";
import { GenosMark } from "@/components/genos-mark";
import { EmptyPlace, Message } from "@/components/message-view";
import { Press } from "@/components/press";
import { CardRow, placeOf, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { askAbout } from "@/features/ask/open-ask";
import { useAsk } from "@/features/ask/use-ask";
import { ListWithField } from "@/features/chat/conversation";
import { LineSymbol } from "@/components/line-symbol";
import { MessageBody } from "@/features/chat/message-body";
import { Reactions } from "@/features/chat/reactions";
import { Media } from "@/features/files/media";
import { useOnCall } from "@/features/huddle/use-things";
import { useFreshFavorites, useStar } from "@/features/find/use-stars";
import { useFlagMark } from "@/features/flags/use-flags";
import { openAddress, openScreen } from "@/features/links/open-address";
import { UndoBar } from "@/components/undo";
import { firstFew, ShowMoreRow, useBackToHeading, useShowAll } from "@/components/show-more-row";
import { useBlockedIds } from "@/features/safety/use-safety";
import { Face } from "@/features/people/face";
import { useCommentFold, useReportItems } from "@/features/safety/comment-safety";
import { FoldLine } from "@/features/safety/fold-line";
import { useChoice } from "@/features/choices/choices";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { TEST_PRESSES, useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, radius, spacing, useIconScale } from "@/theme";
import { type AiAsk, localAiName } from "@shared/ai-asks";
import { readBody } from "@shared/body";
import { format } from "@shared/format";
import { GENOS, isGenosAuthor } from "@shared/genos-author";
import { taskAddress } from "@shared/links";
import type { Message as ChatMessage } from "@shared/messages";
import { groupReactions } from "@shared/reactions";
import { statusName, statusRow } from "@shared/task-list";
import type { TaskComment, TaskPage, TaskRow } from "@shared/task-server";

import { AskLine } from "./ask-line";
import { CommentField } from "./comment-field";
import { FieldInView } from "./field-in-view";
import { statusWord, tintOf } from "./status";
import { Failed, OfflineLine, useRetry } from "./task-list";
import { TaskLine } from "./task-line";
import { TaskSkeleton } from "./task-skeleton";
import { AddSubTask } from "./add-sub-task";
import { TaskDetails } from "./task-details";
import { TaskHead } from "./task-head";
import { useTaskActions } from "./use-task-actions";
import { useAttach } from "./use-attach";
import { TitlePlace, useTitleGone } from "./title-row";
import { useCommentActions } from "./use-comment-actions";
import { useCustomFields } from "./use-custom-fields";
import { useEditDescription } from "./use-description";
import { useEdits } from "./use-edits";
import { useFolds } from "./use-folds";
import { useEffortShown, usePage, useTasks } from "./use-tasks";

type Row =
    | { key: string; heading: string; count: number | string }
    | ({ key: string; child: TaskRow } & Place)
    | { key: string; attached: TaskPage }
    | { key: string; note: string }
    | { key: string; fold: "closed" | "earlier"; count: number; open: boolean }
    | { key: string; comment: TaskComment }
    | { key: string; add: TaskPage }
    | { key: string; description: TaskPage }
    | { key: string; details: boolean }
    | { key: string; fields: TaskPage }
    | ({ key: string; more: number; open: boolean } & Place);

const keyOf = (row: Row) => row.key;
const openTask = (id: string) => openScreen({ screen: "task", id });
/** How long the title says that the link was copied. */
const COPIED_MS = 1_600;
/** What the pictures open in "All details". */
const IN_DETAILS = [
    "task-priority",
    "task-effort",
    "task-milestone",
    "task-parent",
    "task-blockedBy",
    "task-blocking",
];
/** The rows above a comment must be measured before the list can go there, a few at a time. */
const TRY_AGAIN_MS = 80;
const MOST_TRIES = 25;

/** The first few of those that are not finished, how to see the rest, and the finished ones. */
function subTaskRows(unfinished: TaskRow[], done: TaskRow[], all: boolean): Row[] {
    const { shown, more } = firstFew(unfinished, all);
    const count = shown.length + (more ? 1 : 0) + done.length;
    const line = (child: TaskRow, index: number) => ({
        key: `task:${child.id}`,
        child,
        ...placeOf(index, count),
    });
    return [
        ...shown.map(line),
        ...(more
            ? [
                  {
                      key: "more:subtasks",
                      more: unfinished.length,
                      open: all,
                      ...placeOf(shown.length, count),
                  },
              ]
            : []),
        ...done.map((child, index) => line(child, shown.length + (more ? 1 : 0) + index)),
    ];
}

export function TaskScreen({
    id,
    commentId,
    onReady,
}: {
    id: string;
    /** The one that a link leads to. */
    commentId?: string;
    onReady?: () => void;
}) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const tasks = useTasks();
    const key = `task:${id}` as const;
    const page = usePage(key);
    const retry = useRetry(key);
    const [pulled, setPulled] = useState(false);
    const [copied, setCopied] = useState(false);
    const list = useRef<FlatList<Row>>(null);
    const content = useRef<HostInstance>(null);
    const ready = page.status === "ready";
    const { value } = page;
    const folds = useFolds(value?.children, value?.comments, commentId);
    const { open: unfinished, shownFinished, finished, closed, older, earlier } = folds;
    const { isOpen, toggle } = useShowAll();
    const subKey = `task:${id}:subtasks`;
    const allSubs = isOpen(subKey);

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);
    useTestPress("task-end", ready ? () => list.current?.scrollToEnd({ animated: false }) : null);

    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), COPIED_MS);
        return () => clearTimeout(timer);
    }, [copied]);

    const [detailsOpen, setDetailsOpen] = useChoice("taskDetails");

    const rows = useMemo((): Row[] => {
        if (!value) return [];
        const { task, children, comments } = value;
        const { done } = value;
        const description = { key: "description", description: value };
        const under: Row[] = [
            ...(children.length
                ? [
                      {
                          key: "children",
                          heading: task.isMilestone ? t.tasks.inMilestone : t.tasks.subTasks,
                          // A milestone's head says how much is done, just above.
                          count: task.isMilestone ? 0 : `${done.closed}/${done.total}`,
                      },
                  ]
                : []),
            // The row that shows the finished ones says it already when there are any.
            ...(children.length && !unfinished.length && !shownFinished.length && !finished
                ? [{ key: "none-open", note: t.tasks.fold.noneOpen }]
                : []),
            ...subTaskRows(unfinished, shownFinished, allSubs),
            ...(finished
                ? [{ key: "fold:closed", fold: "closed" as const, count: finished, open: closed }]
                : []),
            { key: "add", add: value },
        ];
        return [
            // A task is read before it is broken down; a milestone is its tasks.
            ...(task.isMilestone ? [...under, description] : [description, ...under]),
            { key: "attached", attached: value },
            { key: "comments", heading: t.tasks.comments, count: comments.length },
            ...(older
                ? [{ key: "fold:earlier", fold: "earlier" as const, count: older, open: earlier }]
                : []),
            ...comments
                .slice(earlier ? 0 : older)
                .map((comment) => ({ key: `comment:${comment.id}`, comment })),
            ...(comments.length ? [] : [{ key: "no-comments", note: t.tasks.noComments }]),
            { key: "details", details: detailsOpen },
            ...(detailsOpen ? [{ key: "fields", fields: value }] : []),
        ];
    }, [
        value,
        t,
        unfinished,
        shownFinished,
        allSubs,
        finished,
        closed,
        older,
        earlier,
        detailsOpen,
    ]);
    const closing = useBackToHeading(list, rows);

    // Only once: the person may have moved on when newer comments come.
    const went = useRef(false);
    const tries = useRef(0);
    const latest = useRef(rows);
    useEffect(() => {
        latest.current = rows;
    }, [rows]);
    const target = commentId ? rows.findIndex(({ key }) => key === `comment:${commentId}`) : -1;
    useEffect(() => {
        if (target < 0 || went.current) return;
        went.current = true;
        list.current?.scrollToIndex({ index: target, viewPosition: 0.3, animated: false });
    }, [target]);

    // For the pictures: the tasks under it and the comments, as they are and with all shown.
    const goTo = (key: string, viewPosition: number) => {
        const index = latest.current.findIndex((row) => row.key === key);
        if (index >= 0) list.current?.scrollToIndex({ index, viewPosition, animated: false });
    };
    const showThenGoTo = (show: () => void, key: string, viewPosition: number) => {
        show();
        return new Promise<void>((done) =>
            setTimeout(() => {
                goTo(key, viewPosition);
                done();
            }, TRY_AGAIN_MS)
        );
    };
    useTestPress("task-children", ready ? () => goTo("add", 0.8) : null);
    useTestPress(
        "task-children-shown",
        ready ? () => showThenGoTo(folds.toggleClosed, "add", 0.8) : null
    );
    useTestPress("task-comments", ready ? () => goTo("comments", 0) : null);
    useTestPress(
        "task-comments-shown",
        ready ? () => showThenGoTo(folds.toggleEarlier, "comments", 0) : null
    );

    const openDetails = () => showThenGoTo(() => setDetailsOpen(true), "fields", 0);
    useTestPress("task-more", ready ? openDetails : null);
    // A menu of a field is there only once its row is drawn, so the pictures of one go there.
    const wanted = TEST_PRESSES ? String(Settings.get("genosTestPress") ?? "") : "";
    const inDetails = ready && IN_DETAILS.includes(wanted);
    useEffect(() => {
        if (!inDetails) return;
        setDetailsOpen(true);
        const timer = setTimeout(() => goTo("fields", 0), TRY_AGAIN_MS);
        return () => clearTimeout(timer);
        // Once, when the page is there.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [inDetails]);

    const pull = async () => {
        setPulled(true);
        await tasks?.refresh(key);
        setPulled(false);
    };

    /** What was just written is the last one, once it is in the list. */
    const wrote = useRef(false);
    /** How much of the end of the list the field for comments covers. */
    const under = useRef(0);
    const open = useRef(detailsOpen);
    useEffect(() => {
        open.current = detailsOpen;
    }, [detailsOpen]);
    const count = value?.comments.length;
    useEffect(() => {
        if (!wrote.current) return;
        wrote.current = false;
        const timer = setTimeout(() => {
            // Closed, "All details" is the last row. Open, what was written ends where it begins.
            const index = latest.current.findIndex((row) => row.key === "details");
            if (!open.current || index < 0) return list.current?.scrollToEnd();
            list.current?.scrollToIndex({ index, viewPosition: 1, viewOffset: -under.current });
        }, TRY_AGAIN_MS);
        return () => clearTimeout(timer);
    }, [count]);

    const task = value?.task;
    const title = useTitleGone();
    const address = task?.projectId ? taskAddress(task.projectId, task.id) : null;
    const copy = async (link: string) => {
        await Clipboard.setStringAsync(link);
        haptics.success();
        AccessibilityInfo.announceForAccessibility(t.tasks.copied);
        setCopied(true);
    };

    const effortShown = useEffortShown(task);
    const actions = useTaskActions(task, !effortShown);
    // Read when the page opens: "All details" may be opened without a connection.
    const custom = useCustomFields(task);
    const milestone = task?.isMilestone && task.milestoneId !== null ? task : null;
    useFreshFavorites(!!milestone);
    const star = useStar(
        milestone ? { kind: "milestone", id: milestone.milestoneId!, taskId: milestone.id } : null
    );
    useTestPress("milestone-star", star && !star.on ? star.toggle : null);
    const { ask } = useAsk();
    const askGenos =
        ask && task
            ? () =>
                  askAbout(ask, t, {
                      kind: "task",
                      taskId: Number(task.id),
                      label: task.title || task.displayId,
                  })
            : null;
    useTestPress("task-ask", askGenos);
    const onCall = useOnCall(
        task?.projectId ? { kind: "task", id: Number(task.id), projectId: task.projectId } : null
    );
    const comments = useCommentActions(task, address, (link) => void copy(link));

    return (
        <>
            <Stack.Screen
                options={{
                    title: actions.making
                        ? t.newChat.creating
                        : copied
                          ? t.tasks.copied
                          : (title.gone && task?.title) || task?.displayId || t.detail.task,
                }}
            />
            {address ? (
                <Stack.Toolbar placement="right">
                    {star ? (
                        <Stack.Toolbar.Button
                            icon={star.on ? "star.fill" : "star"}
                            accessibilityLabel={
                                star.on ? t.notes.folder.unstar : t.notes.folder.star
                            }
                            onPress={star.toggle}
                        />
                    ) : null}
                    <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t.tasks.more}>
                        {askGenos ? (
                            <Stack.Toolbar.MenuAction icon="sparkles" onPress={askGenos}>
                                {t.ask.open}
                            </Stack.Toolbar.MenuAction>
                        ) : null}
                        {onCall ? (
                            <Stack.Toolbar.MenuAction icon={onCall.icon} onPress={onCall.run}>
                                {onCall.title}
                            </Stack.Toolbar.MenuAction>
                        ) : null}
                        <Stack.Toolbar.MenuAction icon="link" onPress={() => void copy(address)}>
                            {t.tasks.copyLink}
                        </Stack.Toolbar.MenuAction>
                        <Stack.Toolbar.MenuAction
                            icon="safari"
                            onPress={() => void Linking.openURL(address)}
                        >
                            {t.tasks.openWeb}
                        </Stack.Toolbar.MenuAction>
                        {actions.items.map((one) => (
                            <Stack.Toolbar.MenuAction
                                key={one.title}
                                icon={one.icon as "trash"}
                                destructive={one.destructive}
                                onPress={one.run}
                            >
                                {one.title}
                            </Stack.Toolbar.MenuAction>
                        ))}
                    </Stack.Toolbar.Menu>
                </Stack.Toolbar>
            ) : null}
            <ListWithField
                ground="grouped"
                field={
                    value ? (
                        <CommentField
                            page={value}
                            onSent={() => (wrote.current = true)}
                            editing={comments.editing}
                            onSave={comments.save}
                            onStopEditing={comments.stopEditing}
                        />
                    ) : null
                }
            >
                {(covered) => (
                    <FieldInView list={list} content={content} covered={covered}>
                        <TitlePlace.Provider value={title.place}>
                            <FlatList
                                ref={list}
                                innerViewRef={content}
                                data={rows}
                                keyExtractor={keyOf}
                                // The fields and the newest comments are there at once.
                                initialNumToRender={24}
                                renderItem={({ item }) =>
                                    "heading" in item ? (
                                        <Heading text={item.heading} count={item.count} />
                                    ) : "more" in item ? (
                                        <ShowMoreRow
                                            count={item.more}
                                            list={
                                                value?.task.isMilestone
                                                    ? t.tasks.inMilestone
                                                    : t.tasks.subTasks
                                            }
                                            open={item.open}
                                            first={item.first}
                                            last={item.last}
                                            onPress={(row) => {
                                                closing(item.open, row, "children");
                                                toggle(subKey);
                                            }}
                                        />
                                    ) : "child" in item ? (
                                        <TaskLine
                                            row={item.child}
                                            status={statusWord(
                                                statusName(item.child, value?.statuses),
                                                t
                                            )}
                                            tint={tintOf(statusRow(item.child, value?.statuses))}
                                            detail={item.child.assignee?.name}
                                            personId={item.child.assignee?.userId}
                                            first={item.first}
                                            last={item.last}
                                            today={today}
                                            times={times}
                                            onOpen={openTask}
                                        />
                                    ) : "description" in item ? (
                                        <Description page={item.description} />
                                    ) : "add" in item ? (
                                        item.add.task.projectId === null ? null : (
                                            <AddLine page={item.add} />
                                        )
                                    ) : "details" in item ? (
                                        <FoldRow
                                            text={t.tasks.allDetails}
                                            open={item.details}
                                            onToggle={() => setDetailsOpen(!item.details)}
                                        />
                                    ) : "fields" in item ? (
                                        <TaskDetails
                                            page={item.fields}
                                            more={actions.rows}
                                            custom={custom}
                                            effortShown={effortShown}
                                        />
                                    ) : "note" in item ? (
                                        <ThemedText
                                            variant="secondary"
                                            style={{ paddingHorizontal: spacing.md }}
                                        >
                                            {item.note}
                                        </ThemedText>
                                    ) : "fold" in item ? (
                                        <FoldRow
                                            text={format(t.tasks.fold[item.fold], {
                                                count: item.count,
                                            })}
                                            open={item.open}
                                            onToggle={
                                                item.fold === "closed"
                                                    ? folds.toggleClosed
                                                    : folds.toggleEarlier
                                            }
                                        />
                                    ) : "attached" in item ? (
                                        <Attached task={item.attached.task} />
                                    ) : (
                                        <Comment
                                            taskId={id}
                                            comment={item.comment}
                                            time={times.moment(item.comment.at, today)}
                                            marked={String(item.comment.id) === commentId}
                                            me={tasks?.me ?? ""}
                                            actions={comments}
                                            ask={value?.asks?.asks.find(
                                                (one) => one.commentId === item.comment.id
                                            )}
                                        />
                                    )
                                }
                                onScrollToIndexFailed={({
                                    index,
                                    highestMeasuredFrameIndex: known,
                                }) => {
                                    if (tries.current++ >= MOST_TRIES) return;
                                    // As far as it is known: that brings the next rows.
                                    if (known >= 0)
                                        list.current?.scrollToIndex({
                                            index: known,
                                            animated: false,
                                        });
                                    setTimeout(() => {
                                        // The rows can be fewer now, and the person may have taken over.
                                        if (
                                            index >= latest.current.length ||
                                            tries.current > MOST_TRIES
                                        )
                                            return;
                                        list.current?.scrollToIndex({
                                            index,
                                            viewPosition: 0.3,
                                            animated: false,
                                        });
                                    }, TRY_AGAIN_MS);
                                }}
                                onScroll={title.look}
                                onMomentumScrollEnd={title.look}
                                scrollEventThrottle={50}
                                onScrollBeginDrag={() => {
                                    tries.current = MOST_TRIES + 1;
                                }}
                                contentInsetAdjustmentBehavior="automatic"
                                style={{ backgroundColor: colors.grouped }}
                                keyboardDismissMode="interactive"
                                keyboardShouldPersistTaps="handled"
                                contentContainerStyle={{ paddingBottom: covered + spacing.md }}
                                onContentSizeChange={() => (under.current = covered)}
                                refreshControl={
                                    <RefreshControl
                                        refreshing={pulled}
                                        onRefresh={() => void pull()}
                                    />
                                }
                                ListHeaderComponent={
                                    value ? (
                                        <>
                                            <OfflineLine page={page} />
                                            <TaskHead page={value} />
                                        </>
                                    ) : undefined
                                }
                                ListEmptyComponent={
                                    <EmptyPlace>
                                        {page.status === "gone" ? (
                                            <Message
                                                icon="questionmark.circle"
                                                title={t.tasks.gone.title}
                                                body={t.tasks.gone.body}
                                            />
                                        ) : page.status === "failed" ? (
                                            <Failed onRetry={retry} />
                                        ) : (
                                            <TaskSkeleton rows={4} screen />
                                        )}
                                    </EmptyPlace>
                                }
                            />
                        </TitlePlace.Provider>
                        <UndoBar over={covered} />
                    </FieldInView>
                )}
            </ListWithField>
        </>
    );
}

function Description({ page: { task } }: { page: TaskPage }) {
    const t = useMessages();
    const scale = useIconScale();
    const editDescription = useEditDescription(task);
    const blocks = useMemo(() => readBody(task.body, t.chats.row.refs), [task.body, t]);
    return (
        <View>
            <View style={{ flexDirection: "row", alignItems: "center", paddingEnd: spacing.sm }}>
                <View style={{ flex: 1 }}>
                    <Heading text={t.tasks.description} count={0} />
                </View>
                {editDescription ? (
                    <Press
                        accessibilityRole="button"
                        accessibilityLabel={t.tasks.editDescription}
                        onPress={editDescription}
                        style={{
                            minWidth: MIN_TOUCH,
                            minHeight: MIN_TOUCH,
                            alignItems: "center",
                            justifyContent: "center",
                            // Level with the heading, which has more room above than below.
                            marginTop: 6,
                        }}
                    >
                        <SymbolView
                            name="pencil"
                            tintColor={colors.accentText}
                            size={20 * scale}
                        />
                    </Press>
                ) : null}
            </View>
            <View style={{ paddingHorizontal: spacing.md, paddingBottom: 6 }}>
                {blocks.length ? (
                    <MessageBody blocks={blocks} />
                ) : (
                    <ThemedText variant="secondary">{t.tasks.noDescription}</ThemedText>
                )}
            </View>
        </View>
    );
}

function AddLine({ page: { task, statuses } }: { page: TaskPage }) {
    const t = useMessages();
    const edit = useEdits({ task, statuses });
    const show = useShow();
    return (
        <AddSubTask
            label={task.isMilestone ? t.tasks.addTask : t.tasks.addSubTask}
            canAdd={edit.canEdit}
            onAdd={(title, correlationId) => {
                // What was just added must be seen.
                show(`task:${task.id}:subtasks`);
                return edit.addSubTask(title, correlationId);
            }}
        />
    );
}

/** Opens a long section in full, as when something is added to its end. */
function useShow() {
    const { isOpen, toggle } = useShowAll();
    return (key: string) => {
        if (!isOpen(key)) toggle(key);
    };
}

/** The links and files of the task. */
function Attached({ task }: { task: TaskPage["task"] }) {
    const t = useMessages();
    const scale = useIconScale();
    const attach = useAttach(task);
    const editable = task.projectId !== null;
    const { isOpen, toggle } = useShowAll();
    const show = useShow();
    const linksKey = `task:${task.id}:links`;
    const filesKey = `task:${task.id}:files`;
    const links = firstFew(task.links, isOpen(linksKey));
    const files = firstFew(task.files, isOpen(filesKey));
    const linkRows = links.shown.length + (links.more ? 1 : 0);
    const more = (name: string, items: MenuItem[]) => (
        <Menu
            label={format(t.tasks.optionsFor, { name })}
            items={items}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <SymbolView name="ellipsis" tintColor={colors.textSecondary} size={17 * scale} />
        </Menu>
    );
    return (
        <View>
            {task.links.length || editable ? <Heading text={t.tasks.links} count={0} /> : null}
            {links.shown.map((link, index) => (
                <View key={link.url}>
                    <CardRow
                        {...placeOf(index, linkRows)}
                        indent={22 * scale + 12}
                        label={link.title || link.url}
                        onPress={() => openAddress(link.url)}
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                            minHeight: 48,
                            paddingVertical: 10,
                            ...(editable && { paddingEnd: MIN_TOUCH }),
                        }}
                    >
                        <SymbolView
                            name="link"
                            tintColor={colors.textSecondary}
                            size={22 * scale}
                        />
                        <ThemedText
                            numberOfLines={2}
                            style={{ flex: 1, color: colors.accentText }}
                        >
                            {link.title || link.url}
                        </ThemedText>
                    </CardRow>
                    {/* On the row, but not in it: a screen reader stops at both. */}
                    {editable ? (
                        <View
                            pointerEvents="box-none"
                            style={{
                                position: "absolute",
                                top: 0,
                                bottom: 0,
                                end: spacing.md,
                                justifyContent: "center",
                            }}
                        >
                            {more(
                                link.title || link.url,
                                attach.linkItems(link.url, link.title || link.url)
                            )}
                        </View>
                    ) : null}
                </View>
            ))}
            {links.more ? (
                <ShowMoreRow
                    count={task.links.length}
                    list={t.tasks.links}
                    open={isOpen(linksKey)}
                    {...placeOf(linkRows - 1, linkRows)}
                    onPress={() => toggle(linksKey)}
                />
            ) : null}
            {editable ? (
                <AddSubTask
                    link
                    label={t.tasks.addLink}
                    canAdd={attach.canAdd}
                    onAdd={(url) => {
                        show(linksKey);
                        return attach.addLink(url);
                    }}
                />
            ) : null}
            {task.files.length || editable ? <Heading text={t.tasks.files} count={0} /> : null}
            {task.files.length ? (
                <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
                    {files.shown.map(({ id, url, name, kind }) => (
                        <View
                            key={url}
                            style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                        >
                            <View style={{ flex: 1 }}>
                                <Media
                                    onGrouped
                                    block={{
                                        key: url,
                                        depth: 0,
                                        kind: "media",
                                        media: kind,
                                        url,
                                        name,
                                        caption: "",
                                    }}
                                />
                            </View>
                            {editable && id !== undefined
                                ? more(name, attach.fileItems(id, name))
                                : null}
                        </View>
                    ))}
                    {files.more ? (
                        <View style={{ marginHorizontal: -spacing.md }}>
                            <ShowMoreRow
                                count={task.files.length}
                                list={t.tasks.files}
                                open={isOpen(filesKey)}
                                first
                                last
                                onPress={() => toggle(filesKey)}
                            />
                        </View>
                    ) : null}
                </View>
            ) : null}
            {editable ? (
                <Menu
                    label={t.tasks.addFile}
                    items={attach.sources.map((item) => ({
                        ...item,
                        run: () => {
                            show(filesKey);
                            item.run();
                        },
                    }))}
                >
                    {(pressed) => (
                        <View
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: spacing.sm,
                                minHeight: MIN_TOUCH,
                                paddingHorizontal: spacing.md,
                                opacity: pressed ? 0.6 : 1,
                            }}
                        >
                            {attach.busy ? (
                                <ActivityIndicator size="small" color={colors.textSecondary} />
                            ) : (
                                <LineSymbol name="plus" tintColor={colors.accentText} size={15} />
                            )}
                            <ThemedText style={{ flexShrink: 1, color: colors.accentText }}>
                                {t.tasks.addFile}
                            </ThemedText>
                        </View>
                    )}
                </Menu>
            ) : null}
        </View>
    );
}

const PICTURE = 32;

function Comment({
    taskId,
    comment,
    time,
    marked,
    me,
    actions,
    ask,
}: {
    taskId: string;
    comment: TaskComment;
    /** Where the ask of an AI app in it stands. */
    ask?: AiAsk;
    time: string;
    /** The one that a link led to. */
    marked: boolean;
    me: string;
    actions: ReturnType<typeof useCommentActions>;
}) {
    const t = useMessages();
    const times = useTimes();
    const scale = useIconScale();
    const flag = useFlagMark(comment.messageId ?? null, times);
    /** Holding the comment opens the same menu as its button. */
    const menu = useRef<MenuHandle>(null);
    const blocked = useBlockedIds();
    const groups = groupReactions(
        { reactions: comment.reactions } as unknown as ChatMessage,
        me,
        blocked
    );
    const report = useReportItems(taskId);
    const byGenos = isGenosAuthor(comment.by.userId);
    const name = byGenos ? GENOS : comment.by.name;
    const blocks = useMemo(
        () => readBody(localAiName(comment.body, t.tasks.aiAsk.name), t.chats.row.refs),
        [comment.body, t]
    );
    const { line, hidden } = useCommentFold(comment, marked);
    if (line && hidden) {
        return <FoldLine text={line.text} open={line.open} onToggle={line.toggle} />;
    }
    return (
        <Pressable
            accessible={false}
            testID={`comment-${comment.id}`}
            onLongPress={() => menu.current?.open()}
            style={{
                flexDirection: "row",
                gap: 10,
                marginHorizontal: spacing.sm,
                paddingHorizontal: spacing.sm,
                paddingVertical: 10,
                borderRadius: radius.card,
                borderCurve: "continuous",
                ...(marked && { backgroundColor: colors.accentSubtle }),
            }}
        >
            {byGenos ? (
                <GenosMark size={PICTURE} />
            ) : (
                <Face alone name={name} size={PICTURE} userId={comment.by.userId} />
            )}
            <View style={{ flex: 1, gap: 2 }}>
                {line ? (
                    <FoldLine text={line.text} open={line.open} onToggle={line.toggle} />
                ) : null}
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        alignItems: "baseline",
                        columnGap: 7,
                    }}
                >
                    <ThemedText
                        variant="secondary"
                        style={{ fontWeight: "600", color: colors.text }}
                    >
                        {name}
                    </ThemedText>
                    <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                        {time}
                    </ThemedText>
                    {comment.app ? (
                        <View style={{ alignSelf: "center" }}>
                            <ViaAppMark app={comment.app} />
                        </View>
                    ) : null}
                    {flag ? (
                        <View
                            accessible
                            accessibilityLabel={t.chat.flagged}
                            style={{ alignSelf: "center" }}
                        >
                            <SymbolView
                                name="flag.fill"
                                tintColor={colors.flag}
                                size={13 * scale}
                            />
                        </View>
                    ) : null}
                    <Menu
                        ref={menu}
                        label={format(t.tasks.commentMenu.open, { name })}
                        items={[...actions.itemsOf(comment, ask), ...report(comment, time)]}
                        testPress={marked ? "task-comment-menu" : undefined}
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
                        <SymbolView
                            name="ellipsis"
                            tintColor={colors.textSecondary}
                            size={17 * scale}
                        />
                    </Menu>
                </View>
                <MessageBody blocks={blocks} />
                {ask ? <AskLine ask={ask} testID={`ask-${ask.commentId}`} /> : null}
                <Reactions
                    groups={groups}
                    onPress={(emoji) => actions.toggle(comment, emoji)}
                    onLongPress={(emoji) => actions.who(comment, emoji)}
                    onAdd={() => actions.reactMore(comment)}
                />
            </View>
        </Pressable>
    );
}
