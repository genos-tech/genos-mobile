/** The list that the tab, a folder and the search have in common. */
import { type Href, router } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { Bone } from "@/components/loading/bone";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { placeOf, type Place } from "@/components/rows";
import { ShowMoreRow, useBackToHeading } from "@/components/show-more-row";
import { type RowAction, spokenActions } from "@/components/swipe";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { openScreen } from "@/features/links/open-address";
import { toRoute } from "@/features/links/to-route";
import { Peekable } from "@/features/peek/peekable";
import { useListMoves } from "@/features/navigation/list-moving";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { keyOf, type NoteRow, type Section, type ShelfNote } from "@shared/notes";
import type { Starred } from "@shared/note-folders";

import { ClosedLine, NoteLine, PlaceLine } from "./note-lines";
import { useFreshFavorites, useNoteFavorites } from "./use-note-favorites";
import type { ShownNotes } from "./use-notes";
import { paramsOf, type Within } from "./use-notes-place";

export type ListRow =
    | { key: string; heading: string }
    | ({
          key: string;
          icon: SymbolViewProps["name"];
          name: string;
          count: number;
          section: Section;
          folder?: number;
          /** A project, a milestone or a chat of the section. */
          within?: Within;
          closed?: boolean;
          /** What a folder can be done with, held or through a screen reader. */
          actions?: RowAction[];
      } & Place)
    | ({ key: string; note: NoteRow; depth?: number; detail: string } & Place)
    /** A way to a list of another kind. */
    | ({ key: string; link: { icon: SymbolViewProps["name"]; name: string; to: Href } } & Place)
    /** The row that shows or hides the closed milestones. */
    | { key: string; closedCount: number; shown: boolean; onToggle: () => void }
    | ({
          key: string;
          /** The key of the heading of its list. */
          more: string;
          list: string;
          open: boolean;
          count: number;
          onToggle: () => void;
      } & Place);

const pathOf = (section: Section, within: Within = {}) => {
    const query = new URLSearchParams(paramsOf(within)).toString();
    return `/notes/${section}${query ? `?${query}` : ""}` as const;
};
export const openSection = (section: Section, within?: Within) =>
    router.push(pathOf(section, within) as Href);

const openNote = ({ id, kind }: NoteRow) => openScreen({ screen: "note", id, kind });

const starredNote = ({ id, kind }: NoteRow): Starred => ({ kind: "note", id, noteKind: kind });

export const noteRows = (
    notes: (NoteRow | ShelfNote)[],
    detail: (note: NoteRow) => string
): ListRow[] =>
    notes.map((note, index) => ({
        key: `note:${keyOf(note)}`,
        note,
        depth: "depth" in note ? note.depth : 0,
        detail: detail(note),
        ...placeOf(index, notes.length),
    }));

export function NoteList({
    rows,
    shown,
    empty,
    footer,
    making,
    header,
}: {
    rows: ListRow[];
    shown: ShownNotes;
    /** A new note is on its way from the server, or a folder is being read anew. */
    making?: "note" | "folder" | null;
    /** What stands there when the lists came and have nothing for this screen. */
    empty: ReactElement;
    /** Under the last row. */
    footer?: ReactElement;
    /** Above the first row. */
    header?: ReactElement;
}) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const [pulled, setPulled] = useState(false);
    const favorites = useNoteFavorites();
    useFreshFavorites();
    const star = useRef(favorites.set);
    useEffect(() => {
        star.current = favorites.set;
    });
    // One function for every row, so that a row is not drawn again for nothing.
    const onStar = useCallback(
        (note: NoteRow, on: boolean) => void star.current(starredNote(note), on),
        []
    );
    const { page, offline, refresh, retry } = shown;
    const scroller = useRef<FlatList<ListRow>>(null);
    const closing = useBackToHeading(scroller, rows);
    const moves = useListMoves({});
    const pull = async () => {
        setPulled(true);
        await refresh();
        setPulled(false);
    };
    return (
        <FlatList
            ref={scroller}
            {...moves}
            // Browse and both short lists, at once: a long list is one the person opened.
            initialNumToRender={24}
            data={rows}
            keyExtractor={(item) => item.key}
            renderItem={({ item }) =>
                "heading" in item ? (
                    <Heading text={item.heading} count={0} />
                ) : "more" in item ? (
                    <ShowMoreRow
                        count={item.count}
                        list={item.list}
                        open={item.open}
                        first={item.first}
                        last={item.last}
                        onPress={(row) => {
                            closing(item.open, row, item.more);
                            item.onToggle();
                        }}
                    />
                ) : "closedCount" in item ? (
                    <View style={{ paddingTop: spacing.md }}>
                        <ClosedLine
                            count={item.closedCount}
                            shown={item.shown}
                            onToggle={item.onToggle}
                        />
                    </View>
                ) : "link" in item ? (
                    <PlaceLine
                        icon={item.link.icon}
                        name={item.link.name}
                        first={item.first}
                        last={item.last}
                        onOpen={() => router.push(item.link.to)}
                    />
                ) : "note" in item ? (
                    // Held: a look at it, and its star.
                    <Peekable
                        peek={{
                            kind: "note",
                            id: item.note.id,
                            noteKind: item.note.kind,
                            words: [item.note.title || t.notes.untitled, item.note.place],
                        }}
                        path={toRoute({ screen: "note", id: item.note.id, kind: item.note.kind })}
                        actions={
                            favorites.offers
                                ? [favorites.action(starredNote(item.note))]
                                : undefined
                        }
                    >
                        <NoteLine
                            note={item.note}
                            detail={item.detail}
                            depth={item.depth}
                            first={item.first}
                            last={item.last}
                            today={today}
                            times={times}
                            starred={favorites.has(starredNote(item.note))}
                            onStar={favorites.offers ? onStar : undefined}
                            onOpen={openNote}
                        />
                    </Peekable>
                ) : (
                    <Peekable
                        peek={null}
                        path={pathOf(item.section, item.within ?? { folder: item.folder })}
                        actions={item.actions}
                    >
                        <PlaceLine
                            icon={item.icon}
                            name={item.name}
                            count={item.count}
                            first={item.first}
                            last={item.last}
                            spoken={item.actions && spokenActions(...item.actions)}
                            closed={item.closed}
                            onOpen={() =>
                                openSection(item.section, item.within ?? { folder: item.folder })
                            }
                        />
                    </Peekable>
                )
            }
            contentInsetAdjustmentBehavior="automatic"
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            style={[{ backgroundColor: colors.grouped }, unmirrored]}
            contentContainerStyle={[{ paddingBottom: spacing.lg }, rightToLeftContent]}
            refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void pull()} />}
            ListHeaderComponent={
                <>
                    {header}
                    {making ? (
                        <View
                            style={{
                                flexDirection: "row",
                                paddingHorizontal: spacing.md,
                                paddingVertical: spacing.xs,
                            }}
                        >
                            <Pill
                                grouped
                                icon={making === "note" ? "doc.badge.plus" : "folder"}
                                text={t.notes.folder[making === "note" ? "making" : "reading"]}
                            />
                        </View>
                    ) : null}
                    {offline && page.asOf !== null ? (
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
                                text={format(t.notes.offline, {
                                    time: times.moment(page.asOf, today),
                                })}
                            />
                        </View>
                    ) : null}
                    {/* A heading brings its own room. */}
                    {rows[0] && !("heading" in rows[0]) ? (
                        <View style={{ height: spacing.sm }} />
                    ) : null}
                </>
            }
            ListFooterComponent={footer}
            ListEmptyComponent={
                <EmptyPlace>
                    {page.status === "ready" ? (
                        empty
                    ) : page.status === "loading" ? (
                        <Skeleton />
                    ) : (
                        <Message
                            icon="exclamationmark.circle"
                            title={t.notes.failed.title}
                            body={t.notes.failed.body}
                        >
                            <Button title={t.error.retry} onPress={retry} />
                        </Message>
                    )}
                </EmptyPlace>
            }
        />
    );
}

/** Rows without words, while there is nothing on the device yet. */
function Skeleton() {
    const t = useMessages();
    return (
        <View accessible accessibilityLabel={t.loading} accessibilityState={{ busy: true }}>
            <View
                style={{
                    margin: spacing.md,
                    marginTop: spacing.sm,
                    borderRadius: radius.rows,
                    borderCurve: "continuous",
                    backgroundColor: colors.surface,
                }}
            >
                {([62, 48, 74, 56, 68] as const).map((width) => (
                    <View key={width} style={{ gap: 12, padding: 14, paddingVertical: 16 }}>
                        <Bone width={`${width}%`} height={12} />
                        <Bone width="36%" height={12} />
                    </View>
                ))}
            </View>
            <BreathingMark />
        </View>
    );
}
