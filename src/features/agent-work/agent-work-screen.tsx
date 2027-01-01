/**
 * The Inbox's "Agent work" view: what waits for the person, what their AI apps work on, finished,
 * planned and have not confirmed, and what was picked up of their answers. The same as the web's
 * tab, from the same route.
 */
import { useFocusEffect } from "expo-router";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, type FlatList, RefreshControl, type ScrollViewProps, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { MovingList } from "@/components/moving-list";
import { Pill } from "@/components/pill";
import { placeOf } from "@/components/rows";
import { firstFew, ShowMoreRow, useShowAll } from "@/components/show-more-row";
import { ThemedText } from "@/components/themed-text";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { InboxSkeleton } from "@/features/inbox/inbox-skeleton";
import { RequestCard } from "@/features/inbox/request-card";
import { useChatNames, useInbox, useRequestActions } from "@/features/inbox/use-inbox";
import { openTarget } from "@/features/links/open-target";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import {
    ACTIVE_MS,
    type Answer,
    BOARD_LISTS,
    type BoardListName,
    type BoardRow,
} from "@shared/agent-board";
import { format } from "@shared/format";
import type { Request } from "@shared/inbox";

import {
    AnswerRow,
    answeredHere,
    ConnectButton,
    Counts,
    OpenTaskRow,
    signals,
    TaskRow,
} from "./rows";
import { useAgentWork } from "./use-agent-work";

/** As often as the web reads it while the tab is open. */
const EVERY_MS = 60_000;
/** How long a part stays marked after its number was pressed. */
const MARK_MS = 1600;
/** So many answers, and so many of the planned and unconfirmed, before "Show all". */
const FEW_ANSWERS = 2;
const FEW_ROWS = 3;
/** The bar at the top, once its large title is scrolled away. */
const BAR = 44;
/** Where a person without an AI app is shown how to connect one. */
const FIRST_STEPS = "/first-steps";

type Section = "needs" | "answers" | BoardListName;

type Row =
    | { key: string; kind: "counts" }
    | { key: string; kind: "failed" }
    | { key: string; kind: "heading"; section: Section; text: string; count: number }
    | { key: string; kind: "question"; request: Request }
    | { key: string; kind: "answer"; answer: Answer; first: boolean; last: boolean }
    | {
          key: string;
          kind: "task";
          list: BoardListName;
          row: BoardRow;
          first: boolean;
          last: boolean;
      }
    | { key: string; kind: "open"; row: BoardRow; last: boolean }
    | { key: string; kind: "more"; section: Section; name: string; count: number; open: boolean }
    | { key: string; kind: "note"; text: string };

const keyOf = (row: Row) => row.key;

const openTask = (id: string, projectId: string | null) =>
    openTarget({ app: { screen: "task", id, ...(projectId && { projectId }) } });

const scrollWithKeyboard = (props: ScrollViewProps) => (
    <KeyboardAwareScrollView {...props} bottomOffset={MIN_TOUCH + spacing.lg} />
);

export function AgentWorkScreen({
    onReady,
    header,
}: {
    onReady?: () => void;
    header: ReactElement;
}) {
    const t = useMessages();
    const w = t.agentWork;
    const times = useTimes();
    const now = useToday();
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const names = useChatNames(userId);
    const { inbox, state: inboxState } = useInbox();
    const actions = useRequestActions(inbox);
    const { agents, state } = useAgentWork();
    const insets = useSafeAreaInsets();
    const list = useRef<FlatList<Row>>(null);
    const [pulled, setPulled] = useState(false);
    const [openRow, setOpenRow] = useState<string | null>(null);
    const [marked, setMarked] = useState<Section | null>(null);
    const { isOpen, toggle } = useShowAll();
    /** When it was last read or tried: an age moves on with each try, also a failed one. */
    const [readAt, setReadAt] = useState(() => Date.now());
    const clock = Math.max(readAt, now);

    // Read while it is looked at: on coming to it, every minute, and when the app is back.
    useFocusEffect(
        useCallback(() => {
            const read = () => {
                setReadAt(Date.now());
                void agents?.refresh();
            };
            read();
            const timer = setInterval(read, EVERY_MS);
            const back = AppState.addEventListener("change", (to) => {
                if (to === "active") read();
            });
            const stop = inbox?.watch();
            return () => {
                clearInterval(timer);
                back.remove();
                stop?.();
                inbox?.tidy();
            };
        }, [agents, inbox])
    );

    const questions = useMemo(
        () => inboxState?.requests.filter((one) => one.entry.kind === "question") ?? [],
        [inboxState?.requests]
    );
    const waiting = questions.filter((one) => !one.waiting && !one.result).length;
    // An answer that arrived changes the board, and starts the wait for it to be picked up.
    const settled = questions.filter((one) => one.result).length;
    useEffect(() => {
        if (settled) void agents?.refresh();
    }, [agents, settled]);

    const board = state?.board ?? null;
    const answered = state?.answered;
    const ready = !!state && (state.status !== "loading" || !!board);
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const lists = useMemo(() => {
        const asked = new Set(
            questions.flatMap((one) =>
                one.entry.kind === "question" && !one.result ? [one.entry.taskId] : []
            )
        );
        return Object.fromEntries(
            BOARD_LISTS.map((name) => {
                const all = board?.[name] ?? { rows: [], total: 0 };
                // A task whose question waits is under "Needs you" only. A board that could not
                // be read again grows old: nothing stays "now" for ever.
                const rows = all.rows.filter(
                    (row) =>
                        !asked.has(row.taskId) &&
                        (name !== "active" || !row.at || clock - row.at < ACTIVE_MS)
                );
                return [name, { rows, total: all.total - (all.rows.length - rows.length) }];
            })
        ) as Record<BoardListName, { rows: BoardRow[]; total: number }>;
    }, [board, questions, clock]);

    /** Those that are not on a card above. */
    const answers = useMemo(() => {
        const onCards = new Set(
            questions.map((one) => one.entry.kind === "question" && one.entry.commentId)
        );
        return (answered ?? []).filter((one) => !onCards.has(one.commentId));
    }, [answered, questions]);

    const empty = !questions.length && BOARD_LISTS.every((name) => !lists[name].total);
    const intro = !!board && !board.connected && empty && !answers.length;

    const titles: Record<Section, string> = {
        needs: w.needsYou,
        answers: w.answeredHeading,
        active: w.activeNow,
        finished: w.finishedToday,
        planned: w.planned,
        unconfirmed: w.notConfirmed,
    };

    const rows: Row[] = [];
    // Nothing to count and nothing to show: the screen says why instead.
    if (!intro && (board || questions.length)) {
        rows.push({ key: "counts", kind: "counts" });
        if (state?.status === "failed" && !state.offline) {
            rows.push({ key: "failed", kind: "failed" });
        }
        const heading = (section: Section, count: number) =>
            rows.push({
                key: `heading:${section}`,
                kind: "heading",
                section,
                text: titles[section],
                count,
            });
        if (questions.length) {
            heading("needs", waiting);
            for (const request of questions) {
                rows.push({ key: request.entry.key, kind: "question", request });
            }
        }
        const section = <T,>(
            name: Section,
            items: T[],
            total: number,
            few: number | null,
            add: (item: T, first: boolean, last: boolean) => void
        ) => {
            if (!total) return;
            heading(name, total);
            const open = isOpen(`agents:${name}`);
            const { shown, more } =
                few === null ? { shown: items, more: false } : firstFew(items, open, few);
            shown.forEach((item, index) =>
                add(item, index === 0, !more && index === shown.length - 1)
            );
            if (more) {
                rows.push({
                    key: `more:${name}`,
                    kind: "more",
                    section: name,
                    name: titles[name],
                    count: items.length,
                    open,
                });
            }
            if ((!more || open) && total > items.length) {
                rows.push({
                    key: `note:${name}`,
                    kind: "note",
                    text: format(w.notListed, { count: total - items.length }),
                });
            }
        };
        section("answers", answers, answers.length, FEW_ANSWERS, (answer, first, last) =>
            rows.push({ key: `answer:${answer.commentId}`, kind: "answer", answer, first, last })
        );
        for (const name of BOARD_LISTS) {
            const folds = name === "planned" || name === "unconfirmed";
            section(
                name,
                lists[name].rows,
                lists[name].total,
                folds ? FEW_ROWS : null,
                (row, first, last) => {
                    const key = `task:${row.taskId}`;
                    const open = openRow === key;
                    const canOpen = open && row.projectId !== null;
                    rows.push({
                        key,
                        kind: "task",
                        list: name,
                        row,
                        first,
                        last: last && !canOpen,
                    });
                    if (canOpen) rows.push({ key: `open:${row.taskId}`, kind: "open", row, last });
                }
            );
        }
        if (board && empty && state?.status !== "failed") {
            rows.push({ key: "quiet", kind: "note", text: w.quiet });
        }
    }

    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    const show = (key: string) => {
        const section = key as Section;
        const index = rows.findIndex((row) => row.key === `heading:${section}`);
        if (index < 0) return;
        list.current?.scrollToIndex({ index, viewOffset: insets.top + BAR, animated: true });
        clearTimeout(timer.current);
        setMarked(section);
        timer.current = setTimeout(() => setMarked(null), MARK_MS);
    };
    const counted = (section: Section, label: string, value: number | null, shown: number) => ({
        key: section,
        label,
        value,
        shown: shown > 0,
    });
    const counts = [
        counted("needs", w.needsYou, waiting, questions.length),
        counted("active", w.activeNow, board && lists.active.total, lists.active.total),
        counted("finished", w.finished, board && lists.finished.total, lists.finished.total),
        counted("planned", w.planned, board && lists.planned.total, lists.planned.total),
    ];

    // For the pictures: a task that is opened, and a part that is jumped to.
    const firstTask = lists.active.rows[0];
    useTestPress("agents-open", firstTask ? () => setOpenRow(`task:${firstTask.taskId}`) : null);
    useTestPress("agents-jump", lists.planned.total ? () => show("planned") : null);

    const pull = async () => {
        setPulled(true);
        await Promise.all([agents?.refresh(), inbox?.refresh()]);
        setPulled(false);
    };

    return (
        <MovingList
            ref={list}
            data={rows}
            keyExtractor={keyOf}
            // The few parts are all there at once, so a number at the top can go to any of them.
            initialNumToRender={24}
            onScrollToIndexFailed={({ index, averageItemLength }) =>
                list.current?.scrollToOffset({ offset: index * averageItemLength })
            }
            renderItem={({ item }) => {
                switch (item.kind) {
                    case "counts":
                        return <Counts counts={counts} onPress={show} />;
                    case "failed":
                        return (
                            <View style={{ alignItems: "center", padding: spacing.md }}>
                                <ThemedText variant="secondary">{w.loadFailed}</ThemedText>
                                <Button
                                    variant="link"
                                    title={t.error.retry}
                                    onPress={() => void agents?.refresh()}
                                />
                            </View>
                        );
                    case "heading":
                        return (
                            <View
                                style={
                                    marked === item.section
                                        ? { backgroundColor: colors.accentSubtle }
                                        : undefined
                                }
                            >
                                <Heading text={item.text} count={item.count} />
                            </View>
                        );
                    case "question": {
                        const commentId =
                            item.request.entry.kind === "question" && item.request.entry.commentId;
                        const picked =
                            answered?.find((one) => one.commentId === commentId)?.pickedUp ?? null;
                        return (
                            <RequestCard
                                request={item.request}
                                userId={userId}
                                names={names}
                                times={times}
                                now={now}
                                draft={inboxState?.drafts[item.key] ?? ""}
                                offline={inboxState?.offline ?? false}
                                actions={actions}
                                answeredText={(answer) =>
                                    answeredHere(answer, picked, w, times, now)
                                }
                            />
                        );
                    }
                    case "answer":
                        return (
                            <AnswerRow
                                answer={item.answer}
                                first={item.first}
                                last={item.last}
                                times={times}
                                now={now}
                                onPress={() => openTask(item.answer.taskId, item.answer.projectId)}
                            />
                        );
                    case "task":
                        return (
                            <TaskRow
                                list={item.list}
                                row={item.row}
                                meta={signals(
                                    item.list,
                                    item.row,
                                    board?.today ?? "",
                                    w,
                                    times,
                                    clock
                                )}
                                open={openRow === item.key}
                                first={item.first}
                                last={item.last}
                                times={times}
                                now={now}
                                onToggle={() =>
                                    setOpenRow((was) => (was === item.key ? null : item.key))
                                }
                            />
                        );
                    case "open":
                        return (
                            <OpenTaskRow
                                first={false}
                                last={item.last}
                                onPress={() => openTask(item.row.taskId, item.row.projectId)}
                            />
                        );
                    case "more":
                        return (
                            <ShowMoreRow
                                {...placeOf(1, 2)}
                                count={item.count}
                                list={item.name}
                                open={item.open}
                                onPress={() => toggle(`agents:${item.section}`)}
                            />
                        );
                    case "note":
                        return (
                            <ThemedText
                                variant="footnote"
                                style={{
                                    textAlign: item.key === "quiet" ? "center" : "auto",
                                    paddingHorizontal: spacing.lg,
                                    paddingTop: item.key === "quiet" ? spacing.xl : spacing.sm,
                                }}
                            >
                                {item.text}
                            </ThemedText>
                        );
                }
            }}
            renderScrollComponent={scrollWithKeyboard}
            contentInsetAdjustmentBehavior="automatic"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            style={[{ backgroundColor: colors.grouped }, unmirrored]}
            contentContainerStyle={[{ paddingBottom: spacing.lg }, rightToLeftContent]}
            refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} />}
            ListHeaderComponent={
                <>
                    {header}
                    {state?.offline && state.asOf ? (
                        <View
                            style={{
                                flexDirection: "row",
                                paddingHorizontal: spacing.md,
                                paddingVertical: spacing.xs,
                            }}
                        >
                            <Pill
                                grouped
                                icon="wifi.slash"
                                text={format(w.offline, { time: times.moment(state.asOf, now) })}
                            />
                        </View>
                    ) : null}
                </>
            }
            ListEmptyComponent={
                <EmptyPlace>
                    {intro ? (
                        <Message icon="sparkles" title={w.introTitle} body={w.introBody}>
                            <ConnectButton onPress={() => openTarget({ web: FIRST_STEPS })} />
                        </Message>
                    ) : state?.status === "failed" ? (
                        <Message
                            icon="exclamationmark.circle"
                            title={w.loadFailed}
                            body={w.loadFailedBody}
                        >
                            <Button title={t.error.retry} onPress={() => void agents?.refresh()} />
                        </Message>
                    ) : (
                        <InboxSkeleton />
                    )}
                </EmptyPlace>
            }
        />
    );
}
