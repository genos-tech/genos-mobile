/** The tab: where the notes are, and the ones opened last. */
import { Stack } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { UndoBar } from "@/components/undo";
import { useChoice } from "@/features/choices/choices";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useMessages } from "@/i18n";
import { icons, spacing } from "@/theme";
import { contentsOf } from "@shared/note-folders";
import { type NoteRow, type Section, SECTIONS } from "@shared/notes";

import { type ListRow, NoteList, noteRows } from "./note-list";
import { useFolderActions } from "./use-folder-actions";
import { useImportFile } from "./import-file";
import { useNoteFavorites } from "./use-note-favorites";
import { useNotes } from "./use-notes";
import { useNotesStart } from "./use-notes-place";

const ICONS: Record<Section, SymbolViewProps["name"]> = {
    mine: "person",
    team: "person.2",
    task: icons.task,
    shared: "person.crop.circle.badge.checkmark",
    chat: "bubble.left",
};
/** These have a row also when there is nothing in them. */
const ALWAYS: readonly Section[] = ["mine", "team", "task"];
/** A screen or two of them. The rest is in its section, and the search finds it. */
const RECENT = 20;
/** So many of Favorites and of Recent show at once, so that the other one stays in reach. */
const FIRST = 5;

export function NotesScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const shown = useNotes();
    const { value, status } = shown.page;
    const ready = status === "ready";
    useNotesStart();
    const { can, making, newNote, newFolder, actionsFor } = useFolderActions();
    const importFile = useImportFile();
    const starred = useNoteFavorites().list;
    const [all, setAll] = useChoice("notesAll");

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const listed = useMemo((): ListRow[] => {
        if (!value) return [];
        const where = (note: NoteRow) => note.place || t.notes.sections[note.section];
        const counted = SECTIONS.map((section) => ({
            section,
            count: value.notes.filter((note) => note.section === section).length,
        })).filter(({ section, count }) => count || ALWAYS.includes(section));
        const recent = value.recent.slice(0, RECENT);
        // The starred folders first, then the notes, as they are now: a name can have changed.
        const folders = starred.flatMap((found) => {
            if (found.kind !== "folder") return [];
            return value.folders.filter((one) => String(one.id) === found.id);
        });
        const notes = starred.flatMap((found): NoteRow[] => {
            if (found.kind !== "note") return [];
            const known = value.notes.find(
                (note) => note.id === found.id && note.kind === found.noteKind
            );
            return known ? [known] : [];
        });
        /** A heading, the first rows of its list, and the way to the rest. */
        const list = (
            key: keyof typeof all,
            heading: string,
            found: readonly ListRow[]
        ): ListRow[] => {
            if (!found.length) return [];
            const more = found.length > FIRST;
            const open = all[key];
            const shownRows = more && !open ? found.slice(0, FIRST) : found;
            const count = shownRows.length + (more ? 1 : 0);
            return [
                { key, heading },
                ...shownRows.map((row, index) => ({ ...row, ...placeOf(index, count) })),
                ...(more
                    ? [
                          {
                              key: `more:${key}`,
                              more: key,
                              list: heading,
                              open,
                              count: found.length,
                              onToggle: () => setAll((now) => ({ ...now, [key]: !now[key] })),
                              ...placeOf(count - 1, count),
                          },
                      ]
                    : []),
            ];
        };
        const favorites: ListRow[] = [
            ...folders.map((one) => ({
                key: `favorite:folder:${one.id}`,
                icon: "folder" as const,
                name: one.name,
                count: contentsOf(value, one).notes,
                section: one.section,
                folder: one.id,
            })),
            ...noteRows(notes, where).map((row) => ({ ...row, key: `favorite:${row.key}` })),
        ].map((row, index, every) => ({ ...row, ...placeOf(index, every.length) }));
        return [
            // Where the notes are: always there, so it says so in the same place every time.
            { key: "browse", heading: t.notes.browse },
            ...counted.map(({ section, count }, index) => ({
                key: `section:${section}`,
                icon: ICONS[section],
                name: t.notes.sections[section],
                count,
                section,
                ...placeOf(index, counted.length),
            })),
            ...list("favorites", t.find.headings.favorites, favorites),
            ...list("recent", t.notes.recent, noteRows(recent, where)),
        ];
    }, [value, t, starred, all, setAll]);
    // Made at every draw, so that a menu says what is starred now.
    const rows = listed.map((row): ListRow => {
        if (!("folder" in row) || !value) return row;
        const one = value.folders.find((known) => known.id === row.folder);
        return one ? { ...row, actions: actionsFor(one) } : row;
    });

    return (
        <>
            <TabToolbar
                search="notes"
                menu={
                    can ? (
                        <Stack.Toolbar.Menu icon="plus" accessibilityLabel={t.notes.folder.add}>
                            <Stack.Toolbar.MenuAction
                                icon="doc.badge.plus"
                                onPress={() => newNote(null)}
                            >
                                {t.notes.folder.newNote}
                            </Stack.Toolbar.MenuAction>
                            {importFile.action(null)}
                            <Stack.Toolbar.MenuAction
                                icon="folder.badge.plus"
                                onPress={() => newFolder("mine", null)}
                            >
                                {t.notes.folder.new}
                            </Stack.Toolbar.MenuAction>
                            <Stack.Toolbar.MenuAction
                                icon="person.2"
                                onPress={() => newFolder("team", null)}
                            >
                                {t.notes.folder.newTeam}
                            </Stack.Toolbar.MenuAction>
                        </Stack.Toolbar.Menu>
                    ) : null
                }
            />
            <NoteList
                rows={rows}
                shown={shown}
                making={importFile.importing ? "note" : making}
                // The rows of the sections are there also with nothing in them.
                empty={<Message title={t.notes.empty} />}
                footer={
                    value && ready && !value.notes.length ? (
                        <View style={{ paddingTop: spacing.xl }}>
                            <Message
                                icon="doc.text"
                                title={t.notes.none.title}
                                body={t.notes.none.body}
                            >
                                {can ? (
                                    <Button
                                        variant="primary"
                                        title={t.notes.folder.newNote}
                                        busy={making === "note"}
                                        onPress={() => newNote(null)}
                                        style={{ marginTop: spacing.sm }}
                                    />
                                ) : null}
                            </Message>
                        </View>
                    ) : undefined
                }
            />
            <UndoBar />
        </>
    );
}
