/** The list that the tab, a folder and the search have in common. */
import { router } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import {
    type ComponentRef,
    type ReactElement,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Heading } from "@/components/heading";
import { Bone } from "@/components/loading/bone";
import { BreathingMark } from "@/components/loading/breathing-mark";
import { EmptyPlace, Message } from "@/components/message-view";
import { Pill } from "@/components/pill";
import { placeOf, type Place } from "@/components/rows";
import { type RowAction, spokenActions } from "@/components/swipe";
import { rightToLeftContent, unmirrored } from "@/components/under-large-title";
import { openScreen } from "@/features/links/open-address";
import { toRoute } from "@/features/links/to-route";
import { Peekable } from "@/features/peek/peekable";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { keyOf, type NoteRow, type Section, type ShelfNote } from "@shared/notes";
import type { Starred } from "@shared/note-folders";

import { MoreLine, NoteLine, PlaceLine } from "./note-lines";
import { useFreshFavorites, useNoteFavorites } from "./use-note-favorites";
import type { ShownNotes } from "./use-notes";

export type ListRow =
    | { key: string; heading: string }
    | ({
          key: string;
          icon: SymbolViewProps["name"];
          name: string;
          count: number;
          section: Section;
          folder?: number;
          /** What a folder can be done with, held or through a screen reader. */
          actions?: RowAction[];
      } & Place)
    | ({ key: string; note: NoteRow; depth?: number; detail: string } & Place)
    | ({
          key: string;
          /** The key of the heading of its list. */
          more: string;
          list: string;
          open: boolean;
          count: number;
          onToggle: () => void;
      } & Place);

const pathOf = (section: Section, folder?: number) =>
    `/notes/${section}${folder === undefined ? "" : `?folder=${folder}`}` as const;
export const openSection = (section: Section, folder?: number) =>
    router.push(pathOf(section, folder));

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

/** The height of the bar at the top, once its large title is scrolled away. */
const BAR = 44;

export function NoteList({
    rows,
    shown,
    empty,
    footer,
    making,
}: {
    rows: ListRow[];
    shown: ShownNotes;
    /** A new note is on its way from the server, or a folder is being read anew. */
    making?: "note" | "folder" | null;
    /** What stands there when the lists came and have nothing for this screen. */
    empty: ReactElement;
    /** Under the last row. */
    footer?: ReactElement;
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
    // A list closed from below can take its own rows off the screen, and the person with them.
    const barEnd = useSafeAreaInsets().top + BAR;
    const moreRows = useRef<Record<string, ComponentRef<typeof View> | null>>({});
    const closed = useRef<{ row: ComponentRef<typeof View>; heading: string } | null>(null);
    useEffect(() => {
        const last = closed.current;
        if (!last) return;
        closed.current = null;
        requestAnimationFrame(() =>
            last.row.measureInWindow((_x, y) => {
                const index = rows.findIndex((row) => row.key === last.heading);
                if (y < barEnd && index >= 0) {
                    scroller.current?.scrollToIndex({ index, viewOffset: barEnd });
                }
            })
        );
    }, [rows, barEnd]);
    const pull = async () => {
        setPulled(true);
        await refresh();
        setPulled(false);
    };
    return (
        <FlatList
            ref={scroller}
            // Browse and both short lists, at once: a long list is one the person opened.
            initialNumToRender={24}
            data={rows}
            keyExtractor={(item) => item.key}
            renderItem={({ item }) =>
                "heading" in item ? (
                    <Heading text={item.heading} count={0} />
                ) : "more" in item ? (
                    <View
                        // Not flattened away: it is measured after the list closes.
                        collapsable={false}
                        ref={(row) => {
                            moreRows.current[item.more] = row;
                        }}
                    >
                        <MoreLine
                            title={
                                item.open
                                    ? t.notes.showLess
                                    : format(t.notes.showAll, { count: item.count })
                            }
                            list={item.list}
                            open={item.open}
                            first={item.first}
                            last={item.last}
                            onPress={() => {
                                const row = moreRows.current[item.more];
                                closed.current =
                                    item.open && row ? { row, heading: item.more } : null;
                                item.onToggle();
                            }}
                        />
                    </View>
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
                        path={pathOf(item.section, item.folder)}
                        actions={item.actions}
                    >
                        <PlaceLine
                            icon={item.icon}
                            name={item.name}
                            count={item.count}
                            first={item.first}
                            last={item.last}
                            spoken={item.actions && spokenActions(...item.actions)}
                            onOpen={() => openSection(item.section, item.folder)}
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
