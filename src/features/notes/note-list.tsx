/** The list that the tab, a folder and the search have in common. */
import { router } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { type ReactElement, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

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
import { Peekable } from "@/features/peek/peekable";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { keyOf, type NoteRow, type Section, type ShelfNote } from "@shared/notes";

import { NoteLine, PlaceLine } from "./note-lines";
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
    | ({ key: string; note: NoteRow; depth?: number; detail: string } & Place);

const pathOf = (section: Section, folder?: number) =>
    `/notes/${section}${folder === undefined ? "" : `?folder=${folder}`}` as const;
export const openSection = (section: Section, folder?: number) =>
    router.push(pathOf(section, folder));

const openNote = ({ id, kind }: NoteRow) => openScreen({ screen: "note", id, kind });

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
    making,
}: {
    rows: ListRow[];
    shown: ShownNotes;
    /** A new note is on its way from the server. */
    making?: boolean;
    /** What stands there when the lists came and have nothing for this screen. */
    empty: ReactElement;
}) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const [pulled, setPulled] = useState(false);
    const { page, offline, refresh, retry } = shown;
    const pull = async () => {
        setPulled(true);
        await refresh();
        setPulled(false);
    };
    return (
        <FlatList
            data={rows}
            keyExtractor={(item) => item.key}
            renderItem={({ item }) =>
                "heading" in item ? (
                    <Heading text={item.heading} count={0} />
                ) : "note" in item ? (
                    <NoteLine
                        note={item.note}
                        detail={item.detail}
                        depth={item.depth}
                        first={item.first}
                        last={item.last}
                        today={today}
                        times={times}
                        onOpen={openNote}
                    />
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
                            <Pill grouped icon="doc.badge.plus" text={t.notes.folder.making} />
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
