/** The list that the tasks of this person, of a project and of a search have in common. */
import type { ReactElement } from "react";
import { useCallback, useRef, useState } from "react";
import { type FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { placeOf, type Place } from "@/components/rows";
import { MovingList, rowLeaves } from "@/components/moving-list";
import { firstFew, ShowMoreRow, useBackToHeading } from "@/components/show-more-row";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { UndoBar } from "@/components/undo";
import { retryData } from "@/features/data/data";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { TEST_PRESSES } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import type { Project } from "@shared/projects";
import type { TaskRow } from "@shared/task-server";
import type { Page, PageKey } from "@shared/tasks";

import { ProjectLine } from "./project-line";
import { TaskLine } from "./task-line";
import { type Search, useOffline, useTasks } from "./use-tasks";

export type ListRow =
    | { key: string; heading: string; count: number }
    | ({ key: string; project: Project } & Place)
    | ({ key: string; row: TaskRow } & RowSays & Place)
    /** Something that is no task and draws itself, such as a to-do. */
    | { key: string; shown: ReactElement }
    | ({ key: string; more: Fold } & Place);

/** The end of a long section: what it takes to show the rest of it, and to close it again. */
export interface Fold {
    /** What a screen reader calls the section. */
    name: string;
    /** The row that the list goes back to when the section is closed from below. */
    heading: string;
    /** How many the section has in all. */
    count: number;
    open: boolean;
    toggle: () => void;
}

/** What a list says of a task, besides the task itself. */
export interface RowSays {
    status: string;
    /** The project's own color of that status. */
    tint?: string;
    detail?: string;
    /** Set when `detail` is a person. */
    personId?: string;
    under?: number;
}

const keyOf = (item: ListRow) => item.key;

/**
 * The rows of one card, below a heading if it has one. With `fold` a long one shows its first few;
 * not for a list that is the whole screen.
 */
export function group(
    key: string,
    heading: string | null,
    rows: TaskRow[],
    more: (row: TaskRow) => RowSays,
    fold?: { open: boolean; toggle: () => void }
): ListRow[] {
    const { shown, more: long } = firstFew(rows, !fold || fold.open);
    const ends = !!fold && long;
    const count = shown.length + (ends ? 1 : 0);
    return [
        ...(heading && rows.length
            ? [{ key: `heading:${key}`, heading, count: rows.length }]
            : []),
        ...shown.map((row, index) => ({
            key: `task:${row.id}`,
            row,
            ...more(row),
            ...placeOf(index, count),
        })),
        ...(ends
            ? [
                  {
                      key: `more:${key}`,
                      more: {
                          name: heading ?? "",
                          heading: `heading:${key}`,
                          count: rows.length,
                          ...fold,
                      },
                      ...placeOf(count - 1, count),
                  },
              ]
            : []),
    ];
}

const openTask = (id: string) => openScreen({ screen: "task", id });

export function TaskList({
    rows,
    header,
    empty,
    footer,
    onRefresh,
    onEnd,
}: {
    rows: ListRow[];
    header?: ReactElement | null;
    /** What stands there when there are no rows: loading, failed or really empty. */
    empty: ReactElement;
    /** Below the rows, while a part of them is not there yet. */
    footer?: ReactElement;
    onRefresh?: () => Promise<unknown> | void;
    onEnd?: (() => void) | null;
}) {
    const times = useTimes();
    const today = useToday();
    /** The one whose actions the simulator job takes a picture of. */
    const second = TEST_PRESSES ? rows.filter((item) => "row" in item)[1] : undefined;
    const swiped = second && "row" in second ? second.row.id : null;
    const [pulled, setPulled] = useState(false);
    const [above, setAbove] = useState(0);
    const list = useRef<FlatList<ListRow>>(null);
    const closing = useBackToHeading(list, rows);
    const pull = async () => {
        setPulled(true);
        await onRefresh?.();
        setPulled(false);
    };
    return (
        <>
            <MovingList
                ref={list}
                // A to-do is one line high: with the default the lower half came a moment later.
                initialNumToRender={16}
                data={rows}
                keyExtractor={keyOf}
                renderItem={({ item }) =>
                    "shown" in item ? (
                        item.shown
                    ) : "more" in item ? (
                        <ShowMoreRow
                            count={item.more.count}
                            list={item.more.name}
                            open={item.more.open}
                            first={item.first}
                            last={item.last}
                            onPress={(row) => {
                                closing(item.more.open, row, item.more.heading);
                                rowLeaves();
                                item.more.toggle();
                            }}
                        />
                    ) : "heading" in item ? (
                        <Heading text={item.heading} count={item.count} />
                    ) : "project" in item ? (
                        <ProjectLine project={item.project} first={item.first} last={item.last} />
                    ) : (
                        <TaskLine
                            row={item.row}
                            status={item.status}
                            detail={item.detail}
                            personId={item.personId}
                            tint={item.tint}
                            under={item.under}
                            first={item.first}
                            last={item.last}
                            today={today}
                            times={times}
                            onOpen={openTask}
                            testPress={item.row.id === swiped ? "task-swipe" : undefined}
                        />
                    )
                }
                contentInsetAdjustmentBehavior="automatic"
                // No room for the keyboard: a drag puts it away, and the room the system's own
                // setting adds leaves the list scrolled to where its end is behind the top bar.
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                style={[{ backgroundColor: colors.grouped }, unmirrored]}
                contentContainerStyle={[{ paddingBottom: spacing.lg }, rightToLeftContent]}
                refreshControl={
                    onRefresh ? (
                        <RefreshControl refreshing={pulled} onRefresh={() => void pull()} />
                    ) : undefined
                }
                onEndReached={onEnd ?? undefined}
                onEndReachedThreshold={0.6}
                ListHeaderComponent={
                    <>
                        <View onLayout={({ nativeEvent }) => setAbove(nativeEvent.layout.height)}>
                            {header}
                        </View>
                        {/* A heading brings its own room. */}
                        {rows[0] && !("heading" in rows[0]) ? (
                            <View style={{ height: spacing.sm }} />
                        ) : null}
                    </>
                }
                ListEmptyComponent={<EmptyPlace taken={above}>{empty}</EmptyPlace>}
                ListFooterComponent={rows.length ? footer : undefined}
            />
            <UndoBar />
        </>
    );
}

/** One quiet line above a list. */
export function Line({ text }: { text: string }) {
    return (
        <View
            style={{
                flexDirection: "row",
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
            }}
        >
            <Pill grouped icon="wifi.slash" text={text} />
        </View>
    );
}

/** Says from when the page is, while there is no connection. */
export function OfflineLine({ page }: { page: Page<unknown> }) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const offline = useOffline();
    if (!offline || page.asOf === null || page.status !== "ready") return null;
    return <Line text={format(t.tasks.offline, { time: times.moment(page.asOf, today) })} />;
}

/** Try again, also when the device's own data could not be opened. */
export function useRetry(key: PageKey) {
    const tasks = useTasks();
    return useCallback(() => (tasks ? void tasks.retry(key) : retryData()), [tasks, key]);
}

export function Failed({ onRetry }: { onRetry: () => void }) {
    const t = useMessages();
    return (
        <Message
            icon="exclamationmark.circle"
            title={t.tasks.failed.title}
            body={t.tasks.failed.body}
        >
            <Button title={t.error.retry} onPress={onRetry} />
        </Message>
    );
}

/** What a search shows: the server's answer, or what the device has until it comes. */
export function shownOf(search: Search, here: TaskRow[]): TaskRow[] | null {
    if (search.found) {
        // The server looks for the words as they are typed, the device for each of them.
        const known = new Set(search.found.map((row) => row.id));
        return [...search.found, ...here.filter((row) => !known.has(row.id))];
    }
    if (search.offline) return here;
    return here.length && !search.failed ? here : null;
}
